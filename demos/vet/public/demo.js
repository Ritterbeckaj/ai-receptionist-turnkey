const $ = (selector) => document.querySelector(selector);
const state = { events: [], jobs: [], summary: null, verticals: [], tiers: [], specialty: null, revealed: false };

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function bubble(role, text) {
  const element = document.createElement("div");
  element.className = `bubble ${role}`;
  element.textContent = text;
  $("#transcript").appendChild(element);
  $("#transcript").scrollTop = $("#transcript").scrollHeight;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.detail || `HTTP ${response.status}`);
  return data;
}

function updateMetrics() {
  $("#metric-messages").textContent = document.querySelectorAll(".bubble.user, .bubble.agent").length - 1;
  $("#metric-events").textContent = state.events.length;
  $("#metric-jobs").textContent = state.jobs.length;
}

function renderEvents() {
  const container = $("#tab-events");
  if (!state.events.length) {
    container.innerHTML = '<p class="empty">Run a message to see the event ledger.</p>';
    return;
  }
  container.innerHTML = state.events.slice().reverse().map((event) => `
    <div class="event-item">
      <div class="event-top"><span>${escapeHtml(event.label || event.type)}</span><span class="event-type">${escapeHtml(event.type || "event")}</span></div>
      <div class="event-detail">${escapeHtml(event.detail || "")}</div>
      <div class="event-detail">${escapeHtml(event.channel || "")} · ${escapeHtml(event.tier || "")} · ${escapeHtml(event.created_at || "")}</div>
    </div>`).join("");
}

function renderJobs() {
  const container = $("#tab-jobs");
  if (!state.jobs.length) {
    container.innerHTML = '<p class="empty">Provider calls appear here as dry-run jobs.</p>';
    return;
  }
  container.innerHTML = state.jobs.slice().reverse().map((job) => `
    <div class="job-item">
      <div class="event-top"><span>${escapeHtml(job.kind)}</span><span class="event-type">${escapeHtml(job.mode || "queued")}</span></div>
      <div class="event-detail">${escapeHtml(JSON.stringify(job.payload || { to: job.to, body: job.body }, null, 2))}</div>
    </div>`).join("");
}

function renderSummary() {
  const container = $("#tab-summary");
  if (!state.summary) {
    container.innerHTML = '<p class="empty">Use the voice simulation to generate a call summary.</p>';
    return;
  }
  const summary = state.summary;
  container.innerHTML = `<div class="summary-box"><dl>
    <dt>Caller</dt><dd>${escapeHtml(summary.caller)}</dd>
    <dt>Reason</dt><dd>${escapeHtml(summary.reason)}</dd>
    <dt>Outcome</dt><dd>${escapeHtml(summary.outcome)}</dd>
    <dt>Action items</dt><dd>${summary.actionItems.map((item) => escapeHtml(item)).join("<br>")}</dd>
    <dt>Sent to</dt><dd>${(summary.sentTo || []).map(escapeHtml).join(", ") || "none"}</dd>
    <dt>Boundary</dt><dd>${escapeHtml(summary.disclaimer)}</dd>
  </dl></div>`;
}

function absorb(result) {
  if (result.events) state.events.push(...result.events);
  if (result.jobs) state.jobs.push(...result.jobs);
  if (result.summary) state.summary = result.summary;
  renderEvents(); renderJobs(); renderSummary(); updateMetrics();
}

function activateTab(name) {
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  document.querySelectorAll(".tab-body").forEach((body) => body.classList.toggle("active", body.id === `tab-${name}`));
}

function reveal() {
  state.revealed = true;
  $("#backstage").classList.remove("hidden-details");
  $("#reveal-toggle").textContent = "Backstage revealed";
  activateTab("events");
}

async function sendMessage(message, options = {}) {
  const input = $("#message").value.trim();
  const text = message || input;
  if (!text) return;
  bubble("user", text);
  $("#message").value = "";
  try {
    const result = await api("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        message: text,
        verticalId: $("#vertical").value,
        tierId: $("#tier").value,
        phone: "512-555-0199",
        now: state.specialty?.now || undefined,
        sessionId: "live-demo",
      }),
    });
    bubble("agent", result.text);
    absorb(result);
    if (!options.quiet) renderEvents();
  } catch (error) {
    bubble("system", `Error: ${error.message}`);
  }
}

function renderSpecialty(meta) {
  if (!meta) return;
  state.specialty = meta;
  if (meta.vertical) $("#vertical").value = meta.vertical;
  document.title = `${meta.name} — Live Demo`;
  const hero = $(".hero h1");
  const lede = $(".hero .lede");
  if (hero) hero.textContent = meta.name;
  if (lede) lede.textContent = meta.focus;
  const first = $("#transcript .bubble.agent");
  if (first) first.textContent = meta.focus;
  $("#specialty-title").textContent = meta.name;
  $("#specialty-focus").textContent = meta.focus;
  $("#specialty-capacity").innerHTML = Object.entries(meta.capacity || {}).map(([key, value]) =>
    `<dt>${escapeHtml(String(key).replaceAll("_", " "))}</dt><dd>${escapeHtml(value)}</dd>`).join("");
  $("#specialty-hooks").textContent = (meta.hooks || []).join(" · ");
  $("#specialty-kpis").innerHTML = (meta.kpis || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#specialty-refs").innerHTML = (meta.references || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const prompts = document.querySelector(".quick-prompts");
  if (prompts && meta.scenarios?.length) {
    prompts.innerHTML = meta.scenarios.map((item) =>
      `<button data-prompt="${escapeHtml(item.message)}">${escapeHtml(item.note || item.intent)}</button>`).join("");
  }
}

async function loadMetadata() {
  const [health, verticals, tiers, integrations, specialty] = await Promise.all([
    api("/api/health"), api("/api/verticals"), api("/api/tiers"), api("/api/integrations"), api("/api/specialty"),
  ]);
  state.verticals = verticals.verticals;
  state.tiers = tiers.tiers;
  $("#vertical").innerHTML = state.verticals.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join("");
  $("#tier").innerHTML = state.tiers.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === "pro" ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("");
  renderSpecialty(specialty);
  $("#provider-line").textContent = `Providers: ${Object.entries(health.providers || {}).map(([key, value]) => `${key}=${value}`).join(" · ")}`;
  $("#pricing").innerHTML = state.tiers.map((tier, index) => `
    <article class="price-card ${index === 1 ? "featured" : ""}">
      <h3>${escapeHtml(tier.name)}</h3>
      <div class="price">${escapeHtml(tier.setup)} setup</div>
      <div class="retainer">${escapeHtml(tier.retainer)} retainer · ${escapeHtml(tier.target || "")}</div>
      <ul>${(tier.features || []).map((feature) => `<li>${escapeHtml(String(feature).replaceAll("_", " "))}</li>`).join("")}</ul>
    </article>`).join("");
  $("#integration-map").innerHTML = integrations.adapters.map((adapter) => `
    <div class="adapter"><strong>${escapeHtml(adapter.id)}</strong><span>${escapeHtml(adapter.capability)} · ${escapeHtml(adapter.direction)}</span>
    <p>${escapeHtml(adapter.notes)}</p><p>${escapeHtml(adapter.route)}</p></div>`).join("");
}

async function runTrojan() {
  $("#transcript").innerHTML = "";
  bubble("system", "Demo running: a normal-looking front-desk conversation is also performing back-office work.");
  await api("/api/admin/clear", { method: "POST", body: "{}" });
  state.events = []; state.jobs = []; state.summary = null;
  renderEvents(); renderJobs(); renderSummary(); updateMetrics();
  const script = state.specialty?.scenarios?.map((item) => item.message) || ["Do you take insurance?"];
  for (const message of script) {
    await sendMessage(message, { quiet: true });
    await new Promise((resolve) => setTimeout(resolve, 260));
  }
  const seeded = await api("/api/demo/seed", { method: "POST", body: "{}" });
  for (const turn of seeded.turns) {
    state.events.push(...turn.events);
    state.jobs.push(...turn.jobs);
  }
  renderEvents(); renderJobs(); updateMetrics();
  bubble("system", `Revealed: the same answers also produced ${state.specialty?.focus || "specialty back-office work"}`);
  reveal();
}

async function simulateVoice() {
  const result = await api("/api/voice/connect", {
    method: "POST",
    body: JSON.stringify({ verticalId: $("#vertical").value, tierId: $("#tier").value, now: state.specialty?.now || undefined }),
  });
  result.transcript.forEach((line) => bubble("system", line));
  state.summary = result.summary;
  state.jobs.push(...result.jobs);
  renderJobs(); renderSummary(); updateMetrics(); reveal();
  activateTab("summary");
}

$("#chat-form").addEventListener("submit", (event) => { event.preventDefault(); sendMessage(""); });
document.querySelector(".quick-prompts").addEventListener("click", (event) => {
  const button = event.target.closest("[data-prompt]");
  if (button) sendMessage(button.dataset.prompt);
});
$("#run-trojan").addEventListener("click", runTrojan);
$("#reveal-toggle").addEventListener("click", reveal);
$("#voice-call").addEventListener("click", simulateVoice);
$("#clear-events").addEventListener("click", async () => {
  await api("/api/admin/clear", { method: "POST", body: "{}" });
  state.events = []; state.jobs = []; state.summary = null;
  renderEvents(); renderJobs(); renderSummary(); updateMetrics();
});
document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => activateTab(tab.dataset.tab)));

loadMetadata().catch((error) => bubble("system", `Could not load metadata: ${error.message}`));
