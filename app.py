# ============================================================
#  Smart Travel Planner — Flask Backend
#  IBM Watsonx.ai + Granite Models
# ============================================================

import os
import json
import requests
from datetime import datetime
from flask import Flask, request, jsonify, render_template, session
from flask_cors import CORS
from dotenv import load_dotenv
from ibm_watsonx_ai import Credentials
from ibm_watsonx_ai.foundation_models import ModelInference
from ibm_watsonx_ai.metanames import GenTextParamsMetaNames as GenParams

from agent_instructions import AGENT_INSTRUCTIONS, build_system_prompt

# ── Load environment ──────────────────────────────────────
load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "travel-planner-secret-2024")
CORS(app)

# ── IBM Watsonx credentials ───────────────────────────────
IBM_API_KEY        = os.getenv("IBM_API_KEY", "").strip()
WATSONX_PROJECT_ID = os.getenv("IBM_WATSONX_PROJECT_ID", "").strip()
GRANITE_MODEL_ID   = os.getenv("GRANITE_MODEL_ID", "ibm/granite-3-3-8b-instruct").strip()

# Strip trailing slash — the SDK rejects URLs like "https://us-south.ml.cloud.ibm.com/"
_raw_url = os.getenv("IBM_WATSONX_URL", "https://us-south.ml.cloud.ibm.com").strip().rstrip("/")

# Valid IBM Cloud Watsonx regional base URLs
_VALID_URL_PREFIXES = (
    "https://us-south.ml.cloud.ibm.com",
    "https://eu-de.ml.cloud.ibm.com",
    "https://eu-gb.ml.cloud.ibm.com",
    "https://jp-tok.ml.cloud.ibm.com",
    "https://au-syd.ml.cloud.ibm.com",
    "https://ca-tor.ml.cloud.ibm.com",
)

if _raw_url and not any(_raw_url.startswith(p) for p in _VALID_URL_PREFIXES):
    print(
        f"\n⚠️  WARNING: IBM_WATSONX_URL looks non-standard: '{_raw_url}'\n"
        f"   Expected one of:\n"
        + "\n".join(f"     {p}" for p in _VALID_URL_PREFIXES)
        + "\n   Update IBM_WATSONX_URL in your .env file.\n"
    )

WATSONX_URL = _raw_url or "https://us-south.ml.cloud.ibm.com"

# ── External API endpoints (free, no key) ─────────────────
WEATHER_API_URL     = os.getenv("WEATHER_API_URL",    "https://api.open-meteo.com/v1/forecast")
GEOCODING_API_URL   = os.getenv("GEOCODING_API_URL",  "https://geocoding-api.open-meteo.com/v1/search")
EXCHANGE_RATE_URL   = os.getenv("EXCHANGE_RATE_API_URL", "https://open.er-api.com/v6/latest")

# ── Custom exceptions ─────────────────────────────────────
class WatsonxRateLimitError(Exception):
    """Raised when the Watsonx API returns HTTP 429 (concurrent-request limit)."""


# ── Lazy-load Watsonx model (initialised on first request) ─
_watsonx_model = None

def get_watsonx_model():
    global _watsonx_model
    if _watsonx_model is not None:
        return _watsonx_model

    if not IBM_API_KEY:
        raise ValueError(
            "IBM_API_KEY is not set. Add it to your .env file.\n"
            "Get it from: IBM Cloud → Manage → Access (IAM) → API Keys"
        )
    if not WATSONX_PROJECT_ID:
        raise ValueError(
            "IBM_WATSONX_PROJECT_ID is not set. Add it to your .env file.\n"
            "Get it from: IBM Watsonx.ai → Your Project → Manage → Project ID"
        )
    if not WATSONX_URL.startswith("https://"):
        raise ValueError(
            f"IBM_WATSONX_URL is invalid: '{WATSONX_URL}'\n"
            f"It must start with https:// e.g. https://us-south.ml.cloud.ibm.com"
        )

    try:
        # ibm-watsonx-ai v1.x: pass credentials directly to ModelInference.
        # Do NOT construct a separate APIClient — it triggers an extra auth
        # round-trip and can surface "url not valid" before ModelInference runs.
        credentials = Credentials(url=WATSONX_URL, api_key=IBM_API_KEY)

        rf = AGENT_INSTRUCTIONS["response_format"]
        params = {
            GenParams.DECODING_METHOD:    "greedy",
            GenParams.MAX_NEW_TOKENS:     rf["itinerary_max_tokens"],
            GenParams.MIN_NEW_TOKENS:     50,
            GenParams.TEMPERATURE:        0.7,
            GenParams.TOP_P:              0.9,
            GenParams.REPETITION_PENALTY: 1.1,
        }

        _watsonx_model = ModelInference(
            model_id=GRANITE_MODEL_ID,
            params=params,
            credentials=credentials,
            project_id=WATSONX_PROJECT_ID,
        )
        return _watsonx_model

    except Exception as e:
        # Reset so the next request retries fresh (e.g. after .env is fixed)
        _watsonx_model = None
        raise


# ── Helper: call Watsonx ──────────────────────────────────
def ask_watsonx(user_message: str, group_profile: dict = None,
                max_tokens: int = None) -> str:
    """Send a message to Watsonx Granite and return the text response."""
    model = get_watsonx_model()
    system_prompt = build_system_prompt(group_profile)

    if max_tokens:
        model.params[GenParams.MAX_NEW_TOKENS] = max_tokens

    # Granite chat format
    prompt = (
        f"<|system|>\n{system_prompt}\n<|user|>\n{user_message}\n<|assistant|>\n"
    )

    try:
        response = model.generate_text(prompt=prompt)
    except Exception as e:
        err_str = str(e)
        if "429" in err_str or "consumptionlimitreached" in err_str.lower():
            raise WatsonxRateLimitError(
                "The AI service is currently busy (free-tier concurrent request limit reached). "
                "Please wait a moment and try again."
            ) from e
        raise
    return response.strip() if response else "I'm sorry, I couldn't generate a response. Please try again."


# ── Weather helper ────────────────────────────────────────
def get_weather(destination: str) -> dict:
    """Fetch current weather for a destination via Open-Meteo (free)."""
    try:
        # Step 1: geocode the destination
        geo_resp = requests.get(
            GEOCODING_API_URL,
            params={"name": destination, "count": 1, "language": "en", "format": "json"},
            timeout=8,
        )
        geo_data = geo_resp.json()
        if not geo_data.get("results"):
            return {"error": f"Location '{destination}' not found."}

        loc = geo_data["results"][0]
        lat, lon = loc["latitude"], loc["longitude"]
        city_name = loc.get("name", destination)
        country   = loc.get("country", "")

        # Step 2: fetch weather
        wx_resp = requests.get(
            WEATHER_API_URL,
            params={
                "latitude":   lat,
                "longitude":  lon,
                "current":    "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,apparent_temperature",
                "daily":      "temperature_2m_max,temperature_2m_min,precipitation_sum",
                "forecast_days": 3,
                "timezone":   "auto",
            },
            timeout=8,
        )
        wx = wx_resp.json()
        curr = wx.get("current", {})

        weather_code_desc = _weather_code_to_text(curr.get("weather_code", 0))

        return {
            "city":        city_name,
            "country":     country,
            "temperature": curr.get("temperature_2m"),
            "feels_like":  curr.get("apparent_temperature"),
            "humidity":    curr.get("relative_humidity_2m"),
            "wind_speed":  curr.get("wind_speed_10m"),
            "condition":   weather_code_desc,
            "forecast":    [
                {
                    "date":    wx["daily"]["time"][i],
                    "max":     wx["daily"]["temperature_2m_max"][i],
                    "min":     wx["daily"]["temperature_2m_min"][i],
                    "precip":  wx["daily"]["precipitation_sum"][i],
                }
                for i in range(min(3, len(wx["daily"]["time"])))
            ] if wx.get("daily") else [],
        }
    except Exception as e:
        return {"error": str(e)}


def _weather_code_to_text(code: int) -> str:
    mapping = {
        0: "Clear sky ☀️", 1: "Mainly clear 🌤️", 2: "Partly cloudy ⛅",
        3: "Overcast ☁️", 45: "Foggy 🌫️", 48: "Icy fog 🌫️",
        51: "Light drizzle 🌦️", 53: "Moderate drizzle 🌦️", 55: "Dense drizzle 🌧️",
        61: "Slight rain 🌧️", 63: "Moderate rain 🌧️", 65: "Heavy rain 🌧️",
        71: "Slight snow 🌨️", 73: "Moderate snow 🌨️", 75: "Heavy snow ❄️",
        80: "Slight showers 🌦️", 81: "Moderate showers 🌦️", 82: "Violent showers ⛈️",
        95: "Thunderstorm ⛈️", 96: "Thunderstorm w/ hail ⛈️",
    }
    return mapping.get(code, "Unknown")


# ── Currency helper ───────────────────────────────────────
def get_exchange_rate(from_currency: str = "INR", to_currency: str = "USD") -> dict:
    """Fetch live exchange rate (open.er-api.com — free, no key)."""
    try:
        resp = requests.get(
            f"{EXCHANGE_RATE_URL}/{from_currency.upper()}",
            timeout=8,
        )
        data = resp.json()
        if data.get("result") != "success":
            return {"error": "Exchange rate API unavailable."}

        rates = data.get("rates", {})
        to_upper = to_currency.upper()
        rate = rates.get(to_upper)
        if rate is None:
            return {"error": f"Currency '{to_currency}' not found."}

        return {
            "from":      from_currency.upper(),
            "to":        to_upper,
            "rate":      rate,
            "updated":   data.get("time_last_update_utc", ""),
            "all_rates": {k: v for k, v in rates.items()
                          if k in ["USD", "EUR", "GBP", "AED", "SGD",
                                   "THB", "JPY", "AUD", "CAD", "INR", to_upper]},
        }
    except Exception as e:
        return {"error": str(e)}


# ═══════════════════════════════════════════════════════════
#  ROUTES
# ═══════════════════════════════════════════════════════════

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({
        "status":    "ok",
        "model":     GRANITE_MODEL_ID,
        "url":       WATSONX_URL,          # visible in browser for debugging
        "project_id_set": bool(WATSONX_PROJECT_ID),
        "api_key_set":    bool(IBM_API_KEY),
        "timestamp": datetime.utcnow().isoformat(),
    })


# ── Chat endpoint ─────────────────────────────────────────
@app.route("/api/chat", methods=["POST"])
def chat():
    data          = request.get_json(silent=True) or {}
    user_message  = data.get("message", "").strip()
    group_profile = data.get("group_profile", {})

    if not user_message:
        return jsonify({"error": "Message is required."}), 400

    try:
        rf = AGENT_INSTRUCTIONS["response_format"]
        response = ask_watsonx(
            user_message,
            group_profile=group_profile,
            max_tokens=rf["chat_response_max_tokens"],
        )
        return jsonify({"response": response, "timestamp": datetime.utcnow().isoformat()})
    except WatsonxRateLimitError as e:
        return jsonify({"error": str(e)}), 429
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 503
    except Exception as e:
        return jsonify({"error": f"AI service error: {str(e)}"}), 500


# ── Itinerary endpoint ────────────────────────────────────
@app.route("/api/itinerary", methods=["POST"])
def generate_itinerary():
    data = request.get_json(silent=True) or {}
    destination   = data.get("destination", "").strip()
    duration      = data.get("duration", 5)
    travel_style  = data.get("travel_style", "mixed")
    group_profile = data.get("group_profile", {})
    start_date    = data.get("start_date", "")
    interests     = data.get("interests", [])

    if not destination:
        return jsonify({"error": "Destination is required."}), 400

    interests_str = ", ".join(interests) if interests else "general sightseeing"

    prompt = f"""Generate a detailed {duration}-day travel itinerary for {destination}.

Trip details:
- Duration: {duration} days
- Start date: {start_date or 'flexible'}
- Travel style: {travel_style}
- Interests: {interests_str}
- Group: {json.dumps(group_profile) if group_profile else 'Not specified'}

Please include:
1. Day-by-day plan (Morning / Afternoon / Evening for each day)
2. Top attractions with brief descriptions
3. Local food recommendations (including vegetarian options)
4. Estimated daily budget in INR
5. Best travel tips for this destination
6. Packing suggestions for the season
7. Visa information (for Indian passport holders if international destination)
8. Getting around: local transport options"""

    try:
        rf = AGENT_INSTRUCTIONS["response_format"]
        itinerary = ask_watsonx(prompt, group_profile=group_profile,
                                max_tokens=rf["itinerary_max_tokens"])
        return jsonify({"itinerary": itinerary, "destination": destination,
                        "duration": duration, "timestamp": datetime.utcnow().isoformat()})
    except WatsonxRateLimitError as e:
        return jsonify({"error": str(e)}), 429
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 503
    except Exception as e:
        return jsonify({"error": f"Itinerary generation failed: {str(e)}"}), 500


# ── Budget endpoint ───────────────────────────────────────
@app.route("/api/budget", methods=["POST"])
def calculate_budget():
    data          = request.get_json(silent=True) or {}
    destination   = data.get("destination", "").strip()
    duration      = data.get("duration", 5)
    travelers     = data.get("travelers", 2)
    budget_tier   = data.get("budget_tier", "mid_range")
    group_profile = data.get("group_profile", {})
    include_flight = data.get("include_flight", True)

    if not destination:
        return jsonify({"error": "Destination is required."}), 400

    tiers = AGENT_INSTRUCTIONS["budget_rules"]["budget_tiers"]
    tier_desc = tiers.get(budget_tier, tiers["mid_range"])

    prompt = f"""Create a detailed travel budget breakdown for the following trip:

- Destination: {destination}
- Duration: {duration} days
- Number of travelers: {travelers}
- Budget tier: {budget_tier} ({tier_desc})
- Include flights: {include_flight}
- Group profile: {json.dumps(group_profile) if group_profile else 'Not specified'}

Please provide:
1. Itemised budget table with categories:
   {", ".join(AGENT_INSTRUCTIONS["budget_rules"]["breakdown_categories"])}
2. Per-person cost and total group cost in INR
3. {"Also show costs in local destination currency" if destination.lower() not in ["india", "indian destinations"] else ""}
4. Money-saving tips specific to {destination}
5. Best booking strategy (how far in advance to book)
6. Recommended travel insurance cost estimate"""

    try:
        rf = AGENT_INSTRUCTIONS["response_format"]
        budget_text = ask_watsonx(prompt, group_profile=group_profile,
                                  max_tokens=rf["budget_max_tokens"])
        return jsonify({"budget": budget_text, "destination": destination,
                        "duration": duration, "travelers": travelers,
                        "budget_tier": budget_tier,
                        "timestamp": datetime.utcnow().isoformat()})
    except WatsonxRateLimitError as e:
        return jsonify({"error": str(e)}), 429
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 503
    except Exception as e:
        return jsonify({"error": f"Budget calculation failed: {str(e)}"}), 500


# ── Weather endpoint ──────────────────────────────────────
@app.route("/api/weather", methods=["POST"])
def weather():
    data        = request.get_json(silent=True) or {}
    destination = data.get("destination", "").strip()
    if not destination:
        return jsonify({"error": "Destination is required."}), 400

    result = get_weather(destination)
    if "error" in result:
        return jsonify(result), 404
    return jsonify(result)


# ── Currency endpoint ─────────────────────────────────────
@app.route("/api/currency", methods=["POST"])
def currency():
    data          = request.get_json(silent=True) or {}
    from_currency = data.get("from", "INR")
    to_currency   = data.get("to", "USD")
    amount        = float(data.get("amount", 1))

    result = get_exchange_rate(from_currency, to_currency)
    if "error" in result:
        return jsonify(result), 400

    result["amount"]        = amount
    result["converted"]     = round(amount * result["rate"], 2)
    result["display"]       = f"{amount} {result['from']} = {result['converted']} {result['to']}"
    return jsonify(result)


# ── Packing list endpoint ─────────────────────────────────
@app.route("/api/packing", methods=["POST"])
def packing_list():
    data          = request.get_json(silent=True) or {}
    destination   = data.get("destination", "").strip()
    duration      = data.get("duration", 5)
    season        = data.get("season", "")
    trip_type     = data.get("trip_type", "leisure")
    group_profile = data.get("group_profile", {})

    if not destination:
        return jsonify({"error": "Destination is required."}), 400

    prompt = f"""Generate a comprehensive packing list for:
- Destination: {destination}
- Duration: {duration} days
- Season/Month: {season or 'not specified'}
- Trip type: {trip_type}
- Travelers: {json.dumps(group_profile) if group_profile else 'Not specified'}

Organise the list into sections:
1. 📄 Travel Documents
2. 👔 Clothing & Accessories (weather-appropriate)
3. 💊 Health & Medications
4. 🔌 Electronics & Adapters
5. 🧴 Toiletries & Personal Care
6. 🎒 Bags & Luggage Tips
7. 🍱 Snacks & Food Items (especially for Indian travellers)
8. 🔑 Important Apps & Digital Tools
9. 💰 Money & Cards
10. 🆘 Emergency Items"""

    try:
        packing = ask_watsonx(prompt, group_profile=group_profile, max_tokens=900)
        return jsonify({"packing_list": packing, "destination": destination,
                        "timestamp": datetime.utcnow().isoformat()})
    except WatsonxRateLimitError as e:
        return jsonify({"error": str(e)}), 429
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 503
    except Exception as e:
        return jsonify({"error": f"Packing list generation failed: {str(e)}"}), 500


# ── Destinations suggestions ──────────────────────────────
@app.route("/api/suggestions", methods=["POST"])
def destination_suggestions():
    data          = request.get_json(silent=True) or {}
    preferences   = data.get("preferences", "")
    budget        = data.get("budget", "mid_range")
    duration      = data.get("duration", 5)
    travel_from   = data.get("travel_from", "India")
    group_profile = data.get("group_profile", {})
    month         = data.get("month", datetime.now().strftime("%B"))

    prompt = f"""Suggest 5 ideal travel destinations for the following traveler:
- Travelling from: {travel_from}
- Preferred travel month: {month}
- Trip duration: {duration} days
- Budget: {budget}
- Preferences/Interests: {preferences or 'open to any'}
- Group: {json.dumps(group_profile) if group_profile else 'Not specified'}

For each destination provide:
1. 🌍 Destination name & country
2. ✨ Why it's perfect for this traveler
3. 💰 Estimated total cost in INR
4. 🛂 Visa info for Indian passport
5. 🌤️ Expected weather in {month}
6. ⚡ One unique experience to not miss"""

    try:
        suggestions = ask_watsonx(prompt, group_profile=group_profile, max_tokens=1000)
        return jsonify({"suggestions": suggestions, "month": month,
                        "timestamp": datetime.utcnow().isoformat()})
    except WatsonxRateLimitError as e:
        return jsonify({"error": str(e)}), 429
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 503
    except Exception as e:
        return jsonify({"error": f"Suggestion generation failed: {str(e)}"}), 500


# ── Agent info endpoint (for UI) ──────────────────────────
@app.route("/api/agent-info", methods=["GET"])
def agent_info():
    ai = AGENT_INSTRUCTIONS
    return jsonify({
        "name":            ai["persona"]["name"],
        "role":            ai["persona"]["role"],
        "greeting":        ai["persona"]["greeting"],
        "specialisations": ai["specialisations"],
        "model":           GRANITE_MODEL_ID,
    })


# ═══════════════════════════════════════════════════════════
if __name__ == "__main__":
    host  = os.getenv("FLASK_HOST",  "0.0.0.0")
    port  = int(os.getenv("FLASK_PORT", 5000))
    debug = os.getenv("FLASK_DEBUG", "False").lower() == "true"
    print(f"\n🚀 Smart Travel Planner running → http://{host}:{port}")
    print(f"   Model : {GRANITE_MODEL_ID}")
    print(f"   Debug : {debug}\n")
    app.run(host=host, port=port, debug=debug)
