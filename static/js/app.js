/* ================================================================
   Smart Travel Planner — Frontend Logic
   IBM Watsonx.ai + Granite  |  app.js
   ================================================================ */

/* ── State ──────────────────────────────────────────────────────── */
const state = {
  theme:        localStorage.getItem("theme") || "light",
  activeTab:    "chat",
  groupProfile: JSON.parse(localStorage.getItem("groupProfile") || "{}"),
  chatHistory:  [],
};

/* ── Init ────────────────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(state.theme);
  loadAgentInfo();
  renderActiveProfile();
  showTab("chat");

  // Set today as the minimum date for itinerary
  const dateInput = document.getElementById("itin-date");
  if (dateInput) dateInput.min = new Date().toISOString().split("T")[0];
});

/* ── Theme ───────────────────────────────────────────────────────── */
function toggleTheme() {
  state.theme = state.theme === "light" ? "dark" : "light";
  applyTheme(state.theme);
  localStorage.setItem("theme", state.theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const icon = document.getElementById("themeIcon");
  if (icon) icon.className = theme === "dark" ? "bi bi-sun-fill" : "bi bi-moon-fill";
}

/* ── Tab Navigation ──────────────────────────────────────────────── */
function showTab(tabId) {
  // Hide all panels
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));

  // Show selected
  const panel = document.getElementById(`tab-${tabId}`);
  if (panel) panel.classList.add("active");

  const btn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
  if (btn) btn.classList.add("active");

  state.activeTab = tabId;

  // Scroll to main content on mobile
  if (window.innerWidth < 768) {
    document.getElementById("mainContent").scrollIntoView({ behavior: "smooth" });
  }
}

/* ── Agent Info ──────────────────────────────────────────────────── */
async function loadAgentInfo() {
  try {
    const res = await fetch("/api/agent-info");
    if (!res.ok) return;
    const data = await res.json();

    const nameEl = document.getElementById("agentName");
    if (nameEl) nameEl.textContent = data.name || "Aria";

    const modelEl = document.getElementById("modelInfo");
    if (modelEl) modelEl.textContent = data.model || "Granite 3.3 8B Instruct";

    // Show greeting message in chat
    if (data.greeting) {
      addChatMessage("bot", data.greeting);
    }
  } catch {
    // Fallback greeting
    addChatMessage("bot",
      "👋 **Namaste! I'm Aria**, your AI Travel Consultant powered by IBM Watsonx.\n\n" +
      "I specialise in crafting personalised itineraries for Indian travellers and families. " +
      "How can I help you plan your next adventure? ✈️\n\n" +
      "_Try the quick prompts below or type your question!_"
    );
  }
}

/* ── Chat ────────────────────────────────────────────────────────── */
function handleChatKey(event) {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendChat();
  }
}

async function sendChat() {
  const input  = document.getElementById("chatInput");
  const message = input.value.trim();
  if (!message) return;

  input.value = "";
  addChatMessage("user", message);
  showTyping();
  disableSend(true);

  try {
    const res = await fetch("/api/chat", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ message, group_profile: state.groupProfile }),
    });
    hideTyping();
    const data = await res.json();
    if (data.error) {
      addChatMessage("bot", `⚠️ **Error:** ${data.error}`);
    } else {
      addChatMessage("bot", data.response);
    }
  } catch (err) {
    hideTyping();
    addChatMessage("bot", "⚠️ Network error. Please check your connection and try again.");
  } finally {
    disableSend(false);
  }
}

function sendQuick(message) {
  document.getElementById("chatInput").value = message;
  sendChat();
  showTab("chat");
}

function addChatMessage(role, text) {
  const window = document.getElementById("chatWindow");
  if (!window) return;

  const msgDiv = document.createElement("div");
  msgDiv.className = `chat-msg ${role}`;

  const avatar = role === "bot"
    ? `<div class="chat-avatar"><i class="bi bi-robot"></i></div>`
    : `<div class="chat-avatar"><i class="bi bi-person-fill"></i></div>`;

  const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  msgDiv.innerHTML = `
    ${avatar}
    <div>
      <div class="chat-bubble">${markdownToHtml(text)}</div>
      <div class="chat-time">${timestamp}</div>
    </div>
  `;

  window.appendChild(msgDiv);
  window.scrollTop = window.scrollHeight;

  state.chatHistory.push({ role, text, timestamp });
}

function showTyping() {
  const window = document.getElementById("chatWindow");
  if (!window) return;
  const div = document.createElement("div");
  div.className = "chat-msg bot";
  div.id = "typingIndicator";
  div.innerHTML = `
    <div class="chat-avatar"><i class="bi bi-robot"></i></div>
    <div class="typing-indicator">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>
  `;
  window.appendChild(div);
  window.scrollTop = window.scrollHeight;
}

function hideTyping() {
  const el = document.getElementById("typingIndicator");
  if (el) el.remove();
}

function disableSend(disabled) {
  const btn = document.getElementById("sendBtn");
  if (btn) btn.disabled = disabled;
}

function clearChat() {
  const window = document.getElementById("chatWindow");
  if (window) window.innerHTML = "";
  state.chatHistory = [];
  loadAgentInfo();
}

/* ── Itinerary ──────────────────────────────────────────────────── */
async function generateItinerary() {
  const dest = document.getElementById("itin-dest").value.trim();
  if (!dest) { showToast("Please enter a destination.", "warning"); return; }

  const interests = Array.from(
    document.querySelectorAll(".interests-grid input:checked")
  ).map(el => el.value);

  const payload = {
    destination:   dest,
    duration:      parseInt(document.getElementById("itin-duration").value),
    start_date:    document.getElementById("itin-date").value,
    travel_style:  document.getElementById("itin-style").value,
    interests,
    group_profile: state.groupProfile,
  };

  showLoading("Crafting your personalised itinerary… ✈️");

  try {
    const res  = await fetch("/api/itinerary", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(payload),
    });
    const data = await res.json();
    hideLoading();

    const resultEl = document.getElementById("itinerary-result");
    if (data.error) {
      resultEl.innerHTML = `<div class="alert alert-danger">${data.error}</div>`;
    } else {
      // Store raw data on window so downloadItineraryPDF() can access it
      window._lastItinerary = {
        destination: dest,
        duration:    payload.duration,
        start_date:  payload.start_date,
        style:       payload.travel_style,
        raw:         data.itinerary,
        html:        markdownToHtml(data.itinerary),
      };

      resultEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <h6 class="mb-0 fw-bold"><i class="bi bi-map-fill me-2 text-primary"></i>${dest} — ${payload.duration}-Day Itinerary</h6>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-outline-secondary" onclick="copyResult('itinerary-result')">
              <i class="bi bi-clipboard"></i> Copy
            </button>
            <button class="btn btn-sm btn-pdf" id="pdfBtn" onclick="downloadItineraryPDF()">
              <i class="bi bi-file-earmark-pdf-fill"></i> Download PDF
            </button>
          </div>
        </div>
        ${markdownToHtml(data.itinerary)}
      `;
    }
    resultEl.style.display = "block";
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    hideLoading();
    showToast("Network error. Please try again.", "danger");
  }
}

/* ── Budget ─────────────────────────────────────────────────────── */
async function calculateBudget() {
  const dest = document.getElementById("budget-dest").value.trim();
  if (!dest) { showToast("Please enter a destination.", "warning"); return; }

  const payload = {
    destination:    dest,
    duration:       parseInt(document.getElementById("budget-duration").value),
    travelers:      parseInt(document.getElementById("budget-travelers").value),
    budget_tier:    document.getElementById("budget-tier").value,
    include_flight: document.getElementById("budget-flights").checked,
    group_profile:  state.groupProfile,
  };

  showLoading("Calculating your travel budget… 💰");

  try {
    const res  = await fetch("/api/budget", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(payload),
    });
    const data = await res.json();
    hideLoading();

    const resultEl = document.getElementById("budget-result");
    if (data.error) {
      resultEl.innerHTML = `<div class="alert alert-danger">${data.error}</div>`;
    } else {
      resultEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h6 class="mb-0 fw-bold"><i class="bi bi-cash-coin me-2 text-primary"></i>Budget: ${dest} — ${payload.travelers} traveler(s), ${payload.duration} days</h6>
          <button class="btn btn-sm btn-outline-secondary" onclick="copyResult('budget-result')">
            <i class="bi bi-clipboard"></i> Copy
          </button>
        </div>
        ${markdownToHtml(data.budget)}
      `;
    }
    resultEl.style.display = "block";
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    hideLoading();
    showToast("Network error. Please try again.", "danger");
  }
}

/* ── Packing List ────────────────────────────────────────────────── */
async function generatePacking() {
  const dest = document.getElementById("pack-dest").value.trim();
  if (!dest) { showToast("Please enter a destination.", "warning"); return; }

  const payload = {
    destination:   dest,
    duration:      parseInt(document.getElementById("pack-duration").value),
    season:        document.getElementById("pack-season").value,
    trip_type:     document.getElementById("pack-type").value,
    group_profile: state.groupProfile,
  };

  showLoading("Preparing your smart packing list… 🎒");

  try {
    const res  = await fetch("/api/packing", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(payload),
    });
    const data = await res.json();
    hideLoading();

    const resultEl = document.getElementById("packing-result");
    if (data.error) {
      resultEl.innerHTML = `<div class="alert alert-danger">${data.error}</div>`;
    } else {
      resultEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h6 class="mb-0 fw-bold"><i class="bi bi-bag-check-fill me-2 text-primary"></i>Packing List: ${dest}</h6>
          <button class="btn btn-sm btn-outline-secondary" onclick="copyResult('packing-result')">
            <i class="bi bi-clipboard"></i> Copy
          </button>
        </div>
        ${markdownToHtml(data.packing_list)}
      `;
    }
    resultEl.style.display = "block";
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    hideLoading();
    showToast("Network error. Please try again.", "danger");
  }
}

/* ── Weather ─────────────────────────────────────────────────────── */
async function fetchWeather() {
  const dest = document.getElementById("weather-dest").value.trim();
  if (!dest) { showToast("Please enter a destination.", "warning"); return; }

  showLoading("Fetching live weather… 🌤️");

  try {
    const res  = await fetch("/api/weather", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ destination: dest }),
    });
    const data = await res.json();
    hideLoading();

    const resultEl = document.getElementById("weather-result");
    if (data.error) {
      resultEl.innerHTML = `<div class="alert alert-danger">${data.error}</div>`;
      resultEl.style.display = "block";
      return;
    }

    const forecastHtml = (data.forecast || []).map(f => `
      <div class="forecast-item">
        <div class="f-date">${formatDate(f.date)}</div>
        <div class="f-temps">⬆ ${f.max}°C / ⬇ ${f.min}°C</div>
        <div style="font-size:.75rem;opacity:.75;margin-top:3px;">🌧 ${f.precip}mm</div>
      </div>
    `).join("");

    resultEl.innerHTML = `
      <div class="weather-card">
        <div class="weather-city">📍 ${data.city}${data.country ? ", " + data.country : ""}</div>
        <div class="weather-temp">${data.temperature}°C</div>
        <div class="weather-cond">${data.condition}</div>
        <div class="weather-detail">
          <div class="weather-stat"><div class="val">${data.feels_like}°C</div><div class="lbl">Feels Like</div></div>
          <div class="weather-stat"><div class="val">${data.humidity}%</div><div class="lbl">Humidity</div></div>
          <div class="weather-stat"><div class="val">${data.wind_speed} km/h</div><div class="lbl">Wind</div></div>
        </div>
        ${forecastHtml ? `<div class="forecast-grid">${forecastHtml}</div>` : ""}
      </div>
    `;
    resultEl.style.display = "block";
  } catch (err) {
    hideLoading();
    showToast("Could not fetch weather. Please try again.", "danger");
  }
}

/* ── Currency Converter ──────────────────────────────────────────── */
async function convertCurrency() {
  const amount = parseFloat(document.getElementById("curr-amount").value);
  const from   = document.getElementById("curr-from").value;
  const to     = document.getElementById("curr-to").value;

  if (!amount || amount <= 0) { showToast("Please enter a valid amount.", "warning"); return; }

  showLoading("Fetching live exchange rates… 💱");

  try {
    const res  = await fetch("/api/currency", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ amount, from, to }),
    });
    const data = await res.json();
    hideLoading();

    if (data.error) { showToast(data.error, "danger"); return; }

    document.getElementById("currency-display").textContent = data.display;
    document.getElementById("currency-rate").textContent    = `1 ${data.from} = ${data.rate} ${data.to}`;
    document.getElementById("currency-updated").textContent = data.updated ? `Rates updated: ${data.updated}` : "";

    // Build rates mini-table
    if (data.all_rates) {
      const rows = Object.entries(data.all_rates)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([cur, rate]) => `
          <tr ${cur === to ? 'style="font-weight:700;background:rgba(59,91,219,0.06)"' : ""}>
            <td>${cur}</td>
            <td>${(amount * rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
            <td style="color:var(--text-muted)">${rate}</td>
          </tr>
        `).join("");

      document.getElementById("currency-rates-table").innerHTML = `
        <p class="small text-muted mb-2">All major rates for ${amount.toLocaleString("en-IN")} ${from}:</p>
        <table class="rates-table">
          <thead><tr><th>Currency</th><th>Amount</th><th>Rate</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }

    document.getElementById("currency-result").style.display = "block";
  } catch (err) {
    hideLoading();
    showToast("Could not fetch exchange rates.", "danger");
  }
}

function swapCurrency() {
  const from = document.getElementById("curr-from");
  const to   = document.getElementById("curr-to");
  [from.value, to.value] = [to.value, from.value];
}

/* ── Suggestions ─────────────────────────────────────────────────── */
async function getSuggestions() {
  const payload = {
    preferences:   document.getElementById("sug-prefs").value,
    duration:      document.getElementById("sug-duration").value,
    month:         document.getElementById("sug-month").value,
    budget:        state.groupProfile.budget_tier || "mid_range",
    group_profile: state.groupProfile,
  };

  showLoading("Finding perfect destinations for you… 🌍");

  try {
    const res  = await fetch("/api/suggestions", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(payload),
    });
    const data = await res.json();
    hideLoading();

    const resultEl = document.getElementById("suggestions-result");
    if (data.error) {
      resultEl.innerHTML = `<div class="alert alert-danger small">${data.error}</div>`;
    } else {
      resultEl.innerHTML = `<div style="font-size:.85rem">${markdownToHtml(data.suggestions)}</div>`;
    }
    resultEl.style.display = "block";
  } catch (err) {
    hideLoading();
    showToast("Network error.", "danger");
  }
}

/* ── Group Profile ───────────────────────────────────────────────── */
function saveProfile() {
  const profile = {
    name:          document.getElementById("prof-name").value,
    adults:        parseInt(document.getElementById("prof-adults").value) || 0,
    children:      parseInt(document.getElementById("prof-children").value) || 0,
    seniors:       parseInt(document.getElementById("prof-seniors").value) || 0,
    budget_tier:   document.getElementById("prof-budget").value,
    travel_style:  document.getElementById("prof-style").value,
    diet:          document.getElementById("prof-diet").value,
    special_needs: document.getElementById("prof-needs").value,
    travelers:     (parseInt(document.getElementById("prof-adults").value) || 0) +
                   (parseInt(document.getElementById("prof-children").value) || 0) +
                   (parseInt(document.getElementById("prof-seniors").value) || 0),
  };

  state.groupProfile = profile;
  localStorage.setItem("groupProfile", JSON.stringify(profile));

  // Show success
  const saved = document.getElementById("profile-saved");
  if (saved) { saved.style.display = "block"; setTimeout(() => saved.style.display = "none", 3500); }

  renderProfileSummary(profile);
  renderActiveProfile(profile);
  showToast("Profile saved! ✅", "success");
}

function clearProfile() {
  state.groupProfile = {};
  localStorage.removeItem("groupProfile");
  document.getElementById("prof-name").value     = "";
  document.getElementById("prof-adults").value   = 2;
  document.getElementById("prof-children").value = 0;
  document.getElementById("prof-seniors").value  = 0;
  document.getElementById("prof-budget").value   = "mid_range";
  document.getElementById("prof-style").value    = "General";
  document.getElementById("prof-diet").value     = "No restriction";
  document.getElementById("prof-needs").value    = "";

  const disp = document.getElementById("profile-display");
  if (disp) disp.style.display = "none";

  renderActiveProfile({});
  showToast("Profile cleared.", "info");
}

function renderProfileSummary(profile) {
  const el = document.getElementById("profile-display");
  if (!el || !profile.name) return;

  const total = (profile.adults || 0) + (profile.children || 0) + (profile.seniors || 0);
  el.innerHTML = `
    <h6 class="fw-bold mb-3">👥 ${profile.name || "Group"}</h6>
    <div class="profile-grid">
      <div class="profile-item"><div class="pi-label">Total Travelers</div><div class="pi-value">${total}</div></div>
      <div class="profile-item"><div class="pi-label">Adults</div><div class="pi-value">${profile.adults}</div></div>
      <div class="profile-item"><div class="pi-label">Children</div><div class="pi-value">${profile.children}</div></div>
      <div class="profile-item"><div class="pi-label">Seniors</div><div class="pi-value">${profile.seniors}</div></div>
      <div class="profile-item"><div class="pi-label">Budget</div><div class="pi-value">${capitalize(profile.budget_tier)}</div></div>
      <div class="profile-item"><div class="pi-label">Style</div><div class="pi-value">${profile.travel_style}</div></div>
      <div class="profile-item"><div class="pi-label">Diet</div><div class="pi-value">${profile.diet}</div></div>
      ${profile.special_needs ? `<div class="profile-item"><div class="pi-label">Special Needs</div><div class="pi-value">${profile.special_needs}</div></div>` : ""}
    </div>
  `;
  el.style.display = "block";
}

function renderActiveProfile(profile) {
  profile = profile || state.groupProfile;
  const el = document.getElementById("activeProfileSummary");
  if (!el) return;

  if (!profile || !profile.name) {
    el.innerHTML = `<p class="text-muted small mb-1">No profile set. <a href="#" onclick="showTab('profile')">Create one</a> for personalised recommendations.</p>`;
    return;
  }

  const total = (profile.adults || 0) + (profile.children || 0) + (profile.seniors || 0);
  el.innerHTML = `
    <div class="active-profile-pill mb-2"><i class="bi bi-person-check-fill me-1"></i>${profile.name}</div>
    <div class="small">
      <div><i class="bi bi-people me-1 text-muted"></i>${total} traveler(s)</div>
      <div><i class="bi bi-wallet2 me-1 text-muted"></i>${capitalize(profile.budget_tier || "mid_range")} budget</div>
      <div><i class="bi bi-compass me-1 text-muted"></i>${profile.travel_style || "General"} style</div>
      ${profile.diet && profile.diet !== "No restriction" ? `<div><i class="bi bi-egg-fried me-1 text-muted"></i>${profile.diet}</div>` : ""}
    </div>
  `;
}

function loadProfileFromStorage() {
  const saved = state.groupProfile;
  if (!saved || !saved.name) return;

  if (document.getElementById("prof-name"))     document.getElementById("prof-name").value     = saved.name     || "";
  if (document.getElementById("prof-adults"))   document.getElementById("prof-adults").value   = saved.adults   || 2;
  if (document.getElementById("prof-children")) document.getElementById("prof-children").value = saved.children || 0;
  if (document.getElementById("prof-seniors"))  document.getElementById("prof-seniors").value  = saved.seniors  || 0;
  if (document.getElementById("prof-budget"))   document.getElementById("prof-budget").value   = saved.budget_tier || "mid_range";
  if (document.getElementById("prof-style"))    document.getElementById("prof-style").value    = saved.travel_style || "General";
  if (document.getElementById("prof-diet"))     document.getElementById("prof-diet").value     = saved.diet     || "No restriction";
  if (document.getElementById("prof-needs"))    document.getElementById("prof-needs").value    = saved.special_needs || "";

  renderProfileSummary(saved);
}

/* ── Loading Overlay ─────────────────────────────────────────────── */
function showLoading(text = "Processing…") {
  const overlay = document.getElementById("loadingOverlay");
  const txt     = document.getElementById("loadingText");
  if (overlay) overlay.style.display = "flex";
  if (txt)     txt.textContent = text;
}

function hideLoading() {
  const overlay = document.getElementById("loadingOverlay");
  if (overlay) overlay.style.display = "none";
}

/* ── Toast ───────────────────────────────────────────────────────── */
function showToast(message, type = "info") {
  const toastEl = document.getElementById("appToast");
  const body    = document.getElementById("toastBody");
  if (!toastEl || !body) return;

  const icons = { success: "✅", warning: "⚠️", danger: "❌", info: "ℹ️" };
  body.innerHTML = `${icons[type] || "ℹ️"} ${message}`;

  toastEl.className = `toast align-items-center text-bg-${type === "danger" ? "danger" : type === "warning" ? "warning" : type === "success" ? "success" : "secondary"}`;

  const toast = new bootstrap.Toast(toastEl, { delay: 3000 });
  toast.show();
}

/* ── Copy to Clipboard ───────────────────────────────────────────── */
function copyResult(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const text = el.innerText;
  navigator.clipboard.writeText(text).then(() => {
    showToast("Copied to clipboard! ✅", "success");
  }).catch(() => {
    showToast("Could not copy. Please select and copy manually.", "warning");
  });
}

/* ── Utility: Markdown → HTML ────────────────────────────────────── */
function markdownToHtml(text) {
  if (!text) return "";

  let html = text
    // Headings
    .replace(/^### (.+)$/gm,   "<h3>$1</h3>")
    .replace(/^## (.+)$/gm,    "<h2>$1</h2>")
    .replace(/^# (.+)$/gm,     "<h1>$1</h1>")
    // Bold + italic
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g,     "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g,         "<em>$1</em>")
    .replace(/_(.+?)_/g,           "<em>$1</em>")
    // Inline code
    .replace(/`(.+?)`/g,           "<code>$1</code>")
    // Blockquote
    .replace(/^> (.+)$/gm,         "<blockquote>$1</blockquote>")
    // Horizontal rule
    .replace(/^---$/gm,            "<hr>")
    // Ordered list items
    .replace(/^\d+\. (.+)$/gm,     "<li>$1</li>")
    // Unordered list items (support -, *, •)
    .replace(/^[-*•] (.+)$/gm,     "<li>$1</li>")
    // Wrap consecutive <li> in <ul>
    .replace(/(<li>[\s\S]+?<\/li>)(?!\s*<li>)/g, (m) => `<ul>${m}</ul>`)
    // Line breaks → <br> (but not before/after block elements)
    .replace(/\n\n/g,              "<br><br>")
    .replace(/\n/g,                "<br>");

  return html;
}

/* ── Utility: Date Formatter ─────────────────────────────────────── */
function formatDate(dateStr) {
  try {
    return new Date(dateStr).toLocaleDateString("en-IN", { weekday: "short", month: "short", day: "numeric" });
  } catch { return dateStr; }
}

/* ── Utility: Capitalize ─────────────────────────────────────────── */
function capitalize(str) {
  if (!str) return "";
  return str.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

/* ── Download Itinerary as PDF ───────────────────────────────────── */
async function downloadItineraryPDF() {
  const itin = window._lastItinerary;
  if (!itin) { showToast("No itinerary to download yet.", "warning"); return; }

  const btn = document.getElementById("pdfBtn");
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Generating…'; }

  try {
    const { jsPDF } = window.jspdf;

    // ── Build an off-screen render node ──────────────────────────────
    const node = document.createElement("div");
    node.id = "pdf-render-node";
    node.style.cssText = [
      "position:fixed", "left:-9999px", "top:0",
      "width:794px",          // A4 at 96 dpi
      "background:#ffffff",
      "color:#1a202c",
      "font-family:-apple-system,Segoe UI,sans-serif",
      "font-size:13px",
      "line-height:1.7",
      "padding:0",
      "box-sizing:border-box",
    ].join(";");

    // ── Trip meta ─────────────────────────────────────────────────────
    const dateLabel = itin.start_date
      ? `Starting ${new Date(itin.start_date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`
      : "Flexible dates";
    const generatedOn = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

    node.innerHTML = `
      <!-- Cover header -->
      <div style="
        background:linear-gradient(135deg,#1a1a2e 0%,#0f3460 100%);
        color:#fff;
        padding:36px 48px 28px;
        border-radius:0;
      ">
        <div style="font-size:11px;letter-spacing:1.5px;opacity:.7;text-transform:uppercase;margin-bottom:8px;">
          Smart Travel Planner · IBM Watsonx.ai + Granite
        </div>
        <div style="font-size:28px;font-weight:800;letter-spacing:-0.5px;line-height:1.2;">
          ${itin.destination}
        </div>
        <div style="font-size:14px;opacity:.85;margin-top:6px;">
          ${itin.duration}-Day Itinerary &nbsp;·&nbsp; ${capitalize(itin.style || "General")} Style
        </div>
        <div style="font-size:12px;opacity:.65;margin-top:4px;">${dateLabel}</div>
        <!-- Divider -->
        <div style="border-top:1px solid rgba(255,255,255,.25);margin-top:20px;padding-top:12px;
             display:flex;justify-content:space-between;font-size:10.5px;opacity:.6;">
          <span>Generated: ${generatedOn}</span>
          <span>AI estimates only — verify before booking</span>
        </div>
      </div>

      <!-- Body -->
      <div style="padding:32px 48px 40px;" class="pdf-body">
        ${itin.html}
      </div>

      <!-- Footer strip -->
      <div style="
        background:#f1f3f9;
        border-top:1px solid #e2e8f0;
        padding:10px 48px;
        font-size:10px;
        color:#64748b;
        display:flex;
        justify-content:space-between;
      ">
        <span>Smart Travel Planner · Powered by IBM Watsonx.ai</span>
        <span>${itin.destination} · ${itin.duration} Days</span>
      </div>
    `;

    // ── Inject scoped print styles into the node ──────────────────────
    const style = document.createElement("style");
    style.textContent = `
      #pdf-render-node .pdf-body h1,
      #pdf-render-node .pdf-body h2 {
        font-size: 15px; font-weight: 700; color: #3b5bdb;
        margin: 18px 0 6px; padding-bottom: 4px;
        border-bottom: 1.5px solid #e2e8f0;
      }
      #pdf-render-node .pdf-body h3 {
        font-size: 13px; font-weight: 700; color: #1f2328; margin: 14px 0 4px;
      }
      #pdf-render-node .pdf-body ul,
      #pdf-render-node .pdf-body ol { padding-left: 20px; margin: 6px 0; }
      #pdf-render-node .pdf-body li  { margin-bottom: 3px; }
      #pdf-render-node .pdf-body strong { font-weight: 700; }
      #pdf-render-node .pdf-body em { color: #57606a; }
      #pdf-render-node .pdf-body hr {
        border: none; border-top: 1px solid #e2e8f0; margin: 14px 0;
      }
      #pdf-render-node .pdf-body blockquote {
        border-left: 3px solid #3b5bdb; padding-left: 12px;
        color: #57606a; margin: 10px 0;
      }
      #pdf-render-node .pdf-body code {
        background: #f1f3f9; border: 1px solid #e2e8f0;
        padding: 1px 5px; border-radius: 3px; font-size: .85em;
      }
    `;
    node.appendChild(style);
    document.body.appendChild(node);

    // ── Render to canvas ──────────────────────────────────────────────
    const canvas = await html2canvas(node, {
      scale:           2,       // retina-quality
      useCORS:         true,
      backgroundColor: "#ffffff",
      logging:         false,
      windowWidth:     794,
    });

    document.body.removeChild(node);

    // ── Build PDF (A4) ────────────────────────────────────────────────
    const pdf       = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW     = pdf.internal.pageSize.getWidth();   // 210 mm
    const pageH     = pdf.internal.pageSize.getHeight();  // 297 mm
    const imgW      = pageW;
    const imgH      = (canvas.height * imgW) / canvas.width;
    const imgData   = canvas.toDataURL("image/jpeg", 0.92);

    let yOffset = 0;
    let pageNum = 1;

    while (yOffset < imgH) {
      if (pageNum > 1) pdf.addPage();

      // Clip the portion of the image for this page
      const srcY      = (yOffset / imgH) * canvas.height;
      const sliceH    = Math.min(pageH, imgH - yOffset);
      const srcH      = (sliceH / imgH) * canvas.height;

      // Create a slice canvas
      const slice = document.createElement("canvas");
      slice.width  = canvas.width;
      slice.height = srcH;
      slice.getContext("2d").drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);

      pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pageW, sliceH);

      // Page number footer (except first page which has the cover footer)
      if (pageNum > 1) {
        pdf.setFontSize(8);
        pdf.setTextColor(150);
        pdf.text(`Page ${pageNum}`, pageW / 2, pageH - 4, { align: "center" });
      }

      yOffset += pageH;
      pageNum++;
    }

    // ── Save ──────────────────────────────────────────────────────────
    const safeName = itin.destination.replace(/[^a-zA-Z0-9\s]/g, "").trim().replace(/\s+/g, "_");
    pdf.save(`${safeName}_${itin.duration}Day_Itinerary.pdf`);
    showToast("PDF downloaded! ✅", "success");

  } catch (err) {
    console.error("PDF generation error:", err);
    showToast("PDF generation failed. Try the Copy button instead.", "danger");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-file-earmark-pdf-fill"></i> Download PDF'; }
  }
}

/* ── Load profile form on tab open ───────────────────────────────── */
document.addEventListener("click", (e) => {
  if (e.target.closest('[data-tab="profile"]') || e.target.closest('[onclick*="profile"]')) {
    setTimeout(loadProfileFromStorage, 50);
  }
});
