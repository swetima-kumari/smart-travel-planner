# Smart Travel Planner — IBM Watsonx.ai + Granite

> AI-powered travel planning web app for Indian travellers and families.  
> Built with Python Flask · IBM Watsonx.ai · Granite 3.3 · Bootstrap 5

---

## ✨ Features

| Feature | Description |
|---|---|
| 🤖 **AI Chat** | Real-time conversation with Aria, your AI travel consultant |
| 🗺️ **Itinerary Planner** | Day-by-day AI-generated itineraries with local food, tips, visa info |
| 💰 **Budget Calculator** | Itemised budget breakdown in INR + destination currency |
| 🎒 **Smart Packing List** | Destination & season-specific packing recommendations |
| 🌤️ **Live Weather** | Real-time weather + 3-day forecast via Open-Meteo (free, no key) |
| 💱 **Currency Converter** | Live exchange rates via open.er-api.com (free, no key) |
| 👥 **Group Profiles** | Save family/group details for personalised recommendations |
| 🌍 **Destination Suggestions** | AI-curated destinations matching your preferences |
| 🌙 **Dark Mode** | Full dark/light theme toggle, persisted in localStorage |
| 📱 **Mobile Responsive** | Works on all screen sizes |

---

## 📁 Project Structure

```
TravelAgent/
├── app.py                  # Flask backend + all API routes
├── agent_instructions.py   # ⭐ Customise AI agent behaviour here
├── requirements.txt        # Python dependencies
├── .env.example            # Environment variable template
├── .env                    # Your secrets (DO NOT commit this)
├── .gitignore
├── README.md
├── templates/
│   └── index.html          # Main UI (single-page app)
└── static/
    ├── css/
    │   └── style.css       # All styles (dark mode, animations)
    └── js/
        └── app.js          # Frontend logic (chat, tabs, API calls)
```

---

## 🚀 Quick Start

### 1. Clone / download the project

```bash
git clone <your-repo-url>
cd TravelAgent
```

### 2. Create a virtual environment

```bash
# Windows
python -m venv venv
venv\Scripts\activate

# macOS / Linux
python3 -m venv venv
source venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment variables

```bash
# Copy the example file
cp .env.example .env   # Windows: copy .env.example .env
```

Open `.env` and fill in your IBM Cloud credentials:

```env
IBM_API_KEY=your_ibm_cloud_api_key_here
IBM_WATSONX_PROJECT_ID=your_watsonx_project_id_here
IBM_WATSONX_URL=https://us-south.ml.cloud.ibm.com
GRANITE_MODEL_ID=ibm/granite-3-3-8b-instruct
FLASK_SECRET_KEY=some-random-string-here
```

### 5. Run the application

```bash
python app.py
```

Open your browser at **http://localhost:5000**

---

## 🔑 Getting IBM Watsonx Credentials

### Step 1 — Create an IBM Cloud account
1. Go to [https://cloud.ibm.com](https://cloud.ibm.com) and sign up (free tier available)

### Step 2 — Get your API Key
1. In IBM Cloud dashboard → **Manage → Access (IAM) → API Keys**
2. Click **Create an IBM Cloud API key**
3. Copy the key and add it to `.env` as `IBM_API_KEY`

### Step 3 — Create a Watsonx.ai project
1. Go to [https://dataplatform.cloud.ibm.com](https://dataplatform.cloud.ibm.com)
2. Click **New project → Create an empty project**
3. Give it a name and click **Create**
4. Copy the **Project ID** from project settings and add to `.env` as `IBM_WATSONX_PROJECT_ID`

### Step 4 — Verify the region URL
| Region | URL |
|---|---|
| US South (Dallas) | `https://us-south.ml.cloud.ibm.com` |
| EU Frankfurt | `https://eu-de.ml.cloud.ibm.com` |
| Tokyo | `https://jp-tok.ml.cloud.ibm.com` |
| London | `https://eu-gb.ml.cloud.ibm.com` |

---

## 🎛️ Customising Agent Behaviour

All AI agent settings live in **`agent_instructions.py`**. No restart needed after changes if imported at request time.

```python
# agent_instructions.py

AGENT_INSTRUCTIONS = {
    "persona": {
        "name": "Aria",             # Change agent name
        "tone": "Friendly...",      # Change tone/personality
    },
    "safety_rules": {
        "never_do": [...],          # Add custom guardrails
    },
    "indian_traveler_preferences": {
        "food": "...",              # Adjust food guidance
    },
    "response_format": {
        "use_emoji": True,          # Toggle emoji usage
        "chat_response_max_tokens": 1200,  # Control response length
    },
}
```

**Key sections to customise:**

| Section | What it controls |
|---|---|
| `persona` | Agent name, role, tone, greeting message |
| `specialisations` | Listed expertise areas |
| `itinerary_rules` | Day-plan format, what to include |
| `budget_rules` | Budget tiers, breakdown categories |
| `transport_rules` | Domestic/international transport guidance |
| `safety_rules` | Always-do / never-do guardrails |
| `indian_traveler_preferences` | Food, visa, festivals, currency tips |
| `response_format` | Token limits, emoji, markdown |

---

## 🌐 Available API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET  | `/` | Main UI |
| GET  | `/api/health` | Health check + model info |
| GET  | `/api/agent-info` | Agent name, greeting, specialisations |
| POST | `/api/chat` | AI chat message |
| POST | `/api/itinerary` | Generate day-by-day itinerary |
| POST | `/api/budget` | Calculate travel budget |
| POST | `/api/packing` | Generate packing list |
| POST | `/api/weather` | Live weather for destination |
| POST | `/api/currency` | Currency conversion |
| POST | `/api/suggestions` | AI destination suggestions |

### Example API request

```bash
curl -X POST http://localhost:5000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Plan a 5-day trip to Rajasthan for a family of 4"}'
```

---

## 🚢 Deployment

### Option A — Local Production (Gunicorn)

```bash
# Install gunicorn (already in requirements.txt)
gunicorn -w 4 -b 0.0.0.0:5000 app:app
```

### Option B — Docker

Create `Dockerfile`:

```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 5000
CMD ["gunicorn", "-w", "2", "-b", "0.0.0.0:5000", "app:app"]
```

```bash
docker build -t travel-planner .
docker run -p 5000:5000 --env-file .env travel-planner
```

### Option C — IBM Code Engine (Serverless)

```bash
# Install IBM Cloud CLI + Code Engine plugin
ibmcloud login
ibmcloud ce project create --name travel-planner
ibmcloud ce app create \
  --name travel-planner-app \
  --image icr.io/yournamespace/travel-planner \
  --port 5000 \
  --env-from-secret travel-secrets
```

### Option D — Railway / Render / Fly.io

1. Push your code to GitHub (without `.env`)
2. Set environment variables in the platform dashboard
3. Set start command: `gunicorn app:app`

---

## ⚠️ Important Notes

- **Travel estimates are AI-generated** — always verify prices, visa requirements, and travel advisories before booking
- **Weather data** from Open-Meteo (free, no API key required)
- **Exchange rates** from open.er-api.com (free tier, updates daily)
- **Never commit** your `.env` file to version control

---

## 🛡️ Security Best Practices

- Store all secrets in `.env`, never in code
- Set `FLASK_DEBUG=False` in production
- Use a strong random `FLASK_SECRET_KEY` in production
- Rotate your IBM API key periodically
- Consider rate-limiting the `/api/chat` endpoint in production

---

## 📦 Dependencies

| Package | Version | Purpose |
|---|---|---|
| flask | 3.0.3 | Web framework |
| flask-cors | 4.0.1 | CORS headers |
| python-dotenv | 1.0.1 | Load .env variables |
| ibm-watsonx-ai | 1.1.2 | Watsonx.ai SDK |
| requests | 2.32.3 | HTTP calls (weather, currency) |
| gunicorn | 22.0.0 | Production WSGI server |

---

## 🤝 Customisation Ideas

- Add user authentication (Flask-Login)
- Store itineraries in a database (SQLite / PostgreSQL)
- Add PDF export for itineraries
- Integrate Google Maps API for maps
- Add flight search via Skyscanner/Amadeus API
- Add hotel booking via Booking.com API
- Support Hindi language responses (Granite multilingual model)

---

*Built with ❤️ for Indian travellers · Powered by IBM Watsonx.ai + Granite*
