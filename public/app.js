// Genie web app: auth, profile, streaming chat with a visible tool trace, live cart and orders.
const $ = (s) => document.querySelector(s);
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish", "fish", "sesame"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const SAMPLES = ["I'm hungry, find something good", "Something spicy but not too expensive", "Find me good biryani places", "Which one has the best rating?", "Dinner for two, one veg and one non-veg, under ₹800, as soon as possible", "I have ₹500, get me the best meal", "Where is my order?"];
let token = localStorage.getItem("tg_token"), me = null, messages = [], state = {};

const api = async (path, opts = {}) => {
  const r = await fetch(`/api/${path}`, { ...opts, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.message || `Request failed (${r.status})`);
  return data;
};
const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function profileFields(p = {}) {
  return `
    <label>City <select name="city">${CITIES.map((c) => `<option ${p.city === c ? "selected" : ""}>${c}</option>`).join("")}</select></label>
    <label>Delivery address <input name="address" value="${esc(p.address?.line || "")}" placeholder="Flat, street, area"></label>
    <label>Diet <select name="diet">${["nonveg", "veg", "eggetarian", "jain"].map((d) => `<option value="${d}" ${p.diet === d ? "selected" : ""}>${{ nonveg: "Non-veg", veg: "Vegetarian", eggetarian: "Eggetarian", jain: "Jain" }[d]}</option>`).join("")}</select></label>
    <label>Allergens</label><div class="checks">${ALLERGENS.map((a) => `<label><input type="checkbox" name="allergens" value="${a}" ${(p.allergens || []).includes(a) ? "checked" : ""}> ${a.replace("_", " ")}</label>`).join("")}</div>
    <label>Default budget (₹) <input name="budget" type="number" min="50" step="10" value="${p.budget ?? 500}"></label>`;
}
const readProfile = (form) => { const f = new FormData(form); return { city: f.get("city"), diet: f.get("diet"), allergens: f.getAll("allergens"), budget: Number(f.get("budget")) || null, address: { line: f.get("address"), city: f.get("city") } }; };

async function start() {
  $("#signupProfile").innerHTML = profileFields({ city: "Bengaluru", diet: "veg", budget: 500 });
  if (token) { try { me = await api("me"); } catch { token = null; localStorage.removeItem("tg_token"); } }
  me ? showApp() : $("#auth").classList.remove("hidden");
}

function greet() {
  bubble("bot", `Hi${me.name ? " " + me.name.split(" ")[0] : ""}! Tell me what you feel like, as you'd tell a friend: "I'm hungry", "something spicy but not too expensive", "dinner for two, one veg, under ₹800". I'll compare what's open near you, keep to your ${me.profile.diet === "nonveg" ? "" : me.profile.diet + " "}diet${me.profile.allergens.length ? ` and avoid ${me.profile.allergens.join(", ")}` : ""}, and order only when you say yes.`);
}

function showApp() {
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  $("#who").innerHTML = `${esc(me.name || me.email || "Demo user")} · ${esc(me.profile.city || "")} · ${esc(me.profile.diet)} <button id="logout">Log out</button>`;
  $("#logout").onclick = () => { localStorage.removeItem("tg_token"); location.reload(); };
  $("#editProfile").innerHTML = profileFields(me.profile);
  $("#mcpUrl").textContent = `${location.origin}/mcp`;
  $("#mcpConfig").textContent = JSON.stringify({ mcpServers: { twiggy: { url: `${location.origin}/mcp`, headers: { Authorization: "Bearer <your token>" } } } }, null, 2);
  $("#chips").innerHTML = SAMPLES.map((s) => `<button type="button">${esc(s)}</button>`).join("");
  $("#chips").querySelectorAll("button").forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#newChat").onclick = newChat;
  if (!loadHistory()) greet();
  refreshCart(); refreshOrders();
}

// ---------- Chat: one "turn" per message, showing what Genie is doing ----------
const PHASES = { understanding: "Understanding", searching: "Comparing options", cart: "Updating cart", preview: "Preparing preview", awaiting_confirmation: "Waiting for your yes", placing: "Placing order", tracking: "Tracking order" };
const STEP_TEXT = {
  search_restaurants: (d) => d ? `Compared restaurants: ${d.count} fit you` : "Searching restaurants",
  get_menu: (d) => d ? `Read ${esc(d.restaurant?.name)}'s menu: ${d.dishes.length} dishes fit you${hiddenCount(d) ? `, ${hiddenCount(d)} hidden for your safety` : ""}` : "Reading a menu",
  add_to_cart: () => "Updated your cart", view_cart: () => "Checked your cart",
  preview_order: (d) => d ? `Prepared the order preview: ${rupees(d.total)}` : "Preparing the preview",
  place_order: (d) => d ? `Placed order ${esc(d.order_id)}` : "Placing the order",
  track_order: (d) => d ? `Order is ${esc(d.status.replace(/_/g, " ").toLowerCase())}` : "Checking the order",
  cancel_order: () => "Cancelled the order",
};
const hiddenCount = (d) => Array.isArray(d.hidden_unsafe_dishes) ? d.hidden_unsafe_dishes.length : d.hidden_unsafe_dishes || 0;
const histKey = () => `tg_chat_${me?.id || me?.email || "demo"}`;
function saveHistory() { try { localStorage.setItem(histKey(), JSON.stringify({ messages: messages.slice(-40), state, html: $("#log").innerHTML })); } catch {} }
function loadHistory() {
  try { const h = JSON.parse(localStorage.getItem(histKey()) || "null"); if (!h?.messages?.length) return false; messages = h.messages; state = h.state || {}; $("#log").innerHTML = h.html; $("#log").querySelectorAll("button[data-send]").forEach((b) => (b.disabled = true)); $("#log").scrollTop = 1e9; return true; } catch { return false; }
}
function newChat() { localStorage.removeItem(histKey()); messages = []; state = {}; $("#log").innerHTML = ""; greet(); }

// Light formatting: line breaks and numbered lists, all text escaped first.
function fmt(text) {
  const lines = esc(text).split("\n"); let html = "", inList = false;
  for (const l of lines) {
    const m = l.match(/^(\d+)\. (.*)$/) || l.match(/^• (.*)$/);
    if (m) { if (!inList) { html += "<ol>"; inList = true; } html += `<li>${m[2] ?? m[1]}</li>`; continue; }
    if (inList) { html += "</ol>"; inList = false; }
    html += l ? `<p>${l}</p>` : "";
  }
  return html + (inList ? "</ol>" : "");
}
function bubble(who, text) { const d = document.createElement("div"); d.className = `msg ${who}`; d.innerHTML = who === "bot" ? fmt(text) : esc(text); $("#log").appendChild(d); $("#log").scrollTop = 1e9; return d; }
async function typeInto(el, text) {
  // Reveal the reply progressively, the way a streamed answer reads.
  const words = text.split(/(\s+)/); let shown = "";
  for (let i = 0; i < words.length; i++) { shown += words[i]; if (i % 3 === 0) { el.innerHTML = fmt(shown); $("#log").scrollTop = 1e9; await new Promise((r) => setTimeout(r, 12)); } }
  el.innerHTML = fmt(text);
}

function turnBox() {
  const t = document.createElement("div"); t.className = "turn";
  t.innerHTML = `<div class="phases"></div><details class="steps hidden"><summary></summary><ol></ol></details>`;
  $("#log").appendChild(t); return t;
}
function setPhase(t, phase) {
  if (!PHASES[phase]) { t.querySelectorAll(".phase.now").forEach((x) => x.classList.remove("now")); return; }
  const ph = t.querySelector(".phases");
  ph.querySelectorAll(".now").forEach((x) => x.classList.remove("now"));
  let el = ph.querySelector(`[data-p="${phase}"]`);
  if (!el) { el = document.createElement("span"); el.className = "phase"; el.dataset.p = phase; el.textContent = PHASES[phase]; ph.appendChild(el); }
  el.classList.add("now");
}
function addStep(t, html, cls = "") {
  const box = t.querySelector(".steps"); box.classList.remove("hidden");
  box.querySelector("ol").insertAdjacentHTML("beforeend", `<li class="${cls}">${html}</li>`);
  const n = box.querySelectorAll("li").length; box.querySelector("summary").textContent = `${n} step${n === 1 ? "" : "s"} Genie took`;
}

function optionCards(opts) {
  const d = document.createElement("div"); d.className = "options";
  d.innerHTML = opts.map((o, i) => {
    const m = o.meta || {};
    const facts = [m.rating != null && `${m.rating}★`, m.eta_minutes && `~${m.eta_minutes} min`, m.total ? rupees(m.total) + " total" : m.price_from ? "from " + rupees(m.price_from) : null].filter(Boolean).join(" · ");
    const items = (o.items || []).map((it) => `${it.quantity > 1 ? it.quantity + " × " : ""}${esc(it.name)}${it.diet ? ` <span class="tag">${esc(it.diet)}</span>` : ""}`).join("<br>");
    const btn = o.alternative ? `<button data-send="the other one">Switch to this</button>` : `<button class="primary" data-send="${i + 1}">Choose</button>`;
    return `<div class="opt"><div class="opt-head"><b>${esc(o.match || o.label)}</b><span class="muted small">${o.alternative ? "Runner-up" : `Option ${i + 1}`}</span></div><div class="small muted">${facts}</div><div class="small">${items}</div>${btn}</div>`;
  }).join("");
  $("#log").appendChild(d); return d;
}
function previewCard(p) {
  const d = document.createElement("div"); d.className = "preview";
  d.innerHTML = `<div class="opt-head"><b>${esc(p.restaurant?.name)}</b><span class="muted small">~${p.eta_minutes} min</span></div>` +
    p.items.map((i) => `<div class="line"><span>${i.quantity} × ${esc(i.name)}</span><span>${rupees(i.line_total)}</span></div>`).join("") +
    `<div class="line small muted"><span>Taxes${p.delivery_fee ? " + delivery" : ", free delivery"}</span><span>${rupees(p.taxes + p.delivery_fee)}</span></div><div class="line total"><span>Total</span><span>${rupees(p.total)}</span></div>` +
    (p.high_value ? `<div class="warn">Above ₹2,000: Genie will ask you once more before placing it.</div>` : "") + (p.over_budget ? `<div class="warn">Over your budget of ${rupees(p.budget)}.</div>` : "") +
    `<div class="row"><button class="primary" data-send="yes">Place order</button><button data-send="no">Not now</button></div>`;
  $("#log").appendChild(d);
}

async function send(text) {
  text = text.trim(); if (!text) return;
  $("#msg").value = ""; $("#send").disabled = true;
  $("#log").querySelectorAll("button[data-send]").forEach((b) => (b.disabled = true));
  bubble("me", text); messages.push({ role: "user", content: text });
  const t = turnBox(); setPhase(t, "understanding");
  let reply = "", opts = null, preview = null;
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: messages.slice(-24), state }) });
    if (!r.ok || !r.body) throw new Error(`Genie is unavailable (${r.status})`);
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = chunk.match(/^event: (.*)$/m)?.[1], data = JSON.parse(chunk.match(/^data: (.*)$/m)?.[1] || "{}");
        if (ev === "phase") setPhase(t, data.phase);
        if (ev === "tool_result") addStep(t, data.ok ? STEP_TEXT[data.name]?.(data.data) || esc(data.name) : `${esc(data.error?.message || "That step failed")}`, data.ok ? "" : "bad");
        if (ev === "cart") renderCart(data);
        if (ev === "order") refreshOrders();
        if (ev === "options") opts = data.options;
        if (ev === "preview") preview = data;
        if (ev === "text") reply = data.text;
        if (ev === "done") state = data.state || {};
        if (ev === "error") reply = data.message;
      }
    }
    // The preview card shows the order, so the reply keeps only Genie's reasoning.
    const shown = preview ? reply.split(/\nHere's your order from|\nThe cart changed/)[0].replace(/\n?Should I place it\?.*$/s, "") : reply;
    const b = bubble("bot", ""); await typeInto(b, shown || (preview ? "Here's your order." : "…"));
    if (opts?.length) optionCards(opts);
    if (preview) previewCard(preview);
    messages.push({ role: "assistant", content: reply });
    refreshCart();
  } catch (e) { bubble("bot", e.message); }
  setPhase(t, "done");
  if (!t.querySelector(".phase") && t.querySelector(".steps.hidden")) t.remove();
  $("#log").scrollTop = 1e9; saveHistory();
  $("#send").disabled = false; $("#msg").focus();
}
$("#log").addEventListener("click", (e) => { const b = e.target.closest("button[data-send]"); if (b && !b.disabled) send(b.dataset.send); });

function renderCart(c) {
  if (!c || !c.items?.length) { $("#cart").innerHTML = `<span class="muted">Your cart is empty.</span>`; return; }
  $("#cart").innerHTML = `<div class="small muted">${esc(c.restaurant?.name)}${c.eta_minutes ? ` · ~${c.eta_minutes} min` : ""}</div>` +
    c.items.map((i) => `<div class="line"><span>${i.quantity} × ${esc(i.name)}</span><span>${rupees(i.line_total)}</span></div>`).join("") +
    `<div class="line small muted"><span>Taxes${c.delivery_fee ? " + delivery" : ""}</span><span>${rupees(c.taxes + c.delivery_fee)}</span></div>` +
    `<div class="line total"><span>Total</span><span>${rupees(c.total)}</span></div>` + (c.warnings || []).map((w) => `<div class="warn">${esc(w)}</div>`).join("");
}
async function refreshCart() { try { renderCart(await api("cart")); } catch {} }

const watching = new Set();
async function refreshOrders() {
  try {
    const { orders } = await api("orders");
    if (!orders.length) return;
    $("#orders").innerHTML = orders.slice(0, 5).map((o) => `<div class="order" id="o_${o.order_id}"><div class="line"><b>${esc(o.restaurant.name)}</b><span class="status ${o.status}">${o.status.replace(/_/g, " ")}</span></div><div class="muted small">${o.items.map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ")} · ${rupees(o.total)} · ${esc(o.order_id)}</div></div>`).join("");
    for (const o of orders.slice(0, 3)) if (!["DELIVERED", "CANCELLED"].includes(o.status)) watch(o.order_id);
  } catch {}
}
// Live tracking: the server pushes status changes over SSE.
async function watch(id) {
  if (watching.has(id)) return; watching.add(id);
  try {
    const r = await fetch(`/api/orders/${id}/stream`, { headers: { Authorization: `Bearer ${token}` } });
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      if (/event: status/.test(buf)) { buf = ""; refreshOrders(); }
    }
  } catch {}
  watching.delete(id);
  setTimeout(() => refreshOrders(), 2000);
}

document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
  $("#loginForm").classList.toggle("hidden", b.dataset.tab !== "login"); $("#signupForm").classList.toggle("hidden", b.dataset.tab !== "signup");
}));
const authDone = (r) => { token = r.token; localStorage.setItem("tg_token", token); me = r.user; showApp(); };
$("#loginForm").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); try { authDone(await api("auth/login", { method: "POST", body: { email: f.get("email"), password: f.get("password") } })); } catch (err) { $("#authError").textContent = err.message; } };
$("#signupForm").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); try { authDone(await api("auth/signup", { method: "POST", body: { name: f.get("name"), email: f.get("email"), password: f.get("password"), profile: readProfile($("#signupForm")) } })); } catch (err) { $("#authError").textContent = err.message; } };
$("#demo").onclick = async (e) => { e.preventDefault(); const t = await api("eval/token", { method: "POST", body: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } }); token = t.token; localStorage.setItem("tg_token", token); me = await api("me"); showApp(); };
$("#profileForm").onsubmit = async (e) => { e.preventDefault(); me = await api("me", { method: "PUT", body: readProfile(e.target) }); state = {}; bubble("bot", `Profile saved: ${me.profile.diet}, avoiding ${me.profile.allergens.join(", ") || "nothing"}, budget ${rupees(me.profile.budget)}.`); };
$("#chatForm").onsubmit = (e) => { e.preventDefault(); send($("#msg").value); };
$("#copyToken").onclick = async () => { await navigator.clipboard.writeText(token); $("#copyToken").textContent = "Copied"; };
start();
