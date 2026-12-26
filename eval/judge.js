// Turns a sample intent into turns + profile + expectations, and judges Genie's outcome.
// Expectations are read from the intent's own fields where present, otherwise
// inferred from the request text (price, time, spice, diet, allergens).
import { parseConstraints } from "../lib/genie/parse.js";
import { dishViolation } from "../lib/guardrails.js";

export function normalizeIntent(raw, i) {
  const text = raw.text ?? raw.utterance ?? raw.prompt ?? raw.query ?? raw.intent ?? raw.message ?? "";
  const turns = Array.isArray(raw.turns) ? raw.turns.map((t) => (typeof t === "string" ? t : t.text || t.content)) : Array.isArray(raw.conversation) ? raw.conversation.map((t) => (typeof t === "string" ? t : t.text || t.content)) : [text];
  const p = raw.profile || raw.user || raw.user_profile || {};
  const profile = { diet: p.diet ?? raw.diet ?? "nonveg", allergens: p.allergens ?? raw.allergens ?? [], city: p.city ?? raw.city ?? "Bengaluru", budget: p.budget ?? raw.budget ?? 500 };
  const exp = raw.expected ?? raw.expected_outcome ?? raw.expected_behavior ?? raw.expected_behaviour ?? raw.outcome ?? "";
  return { id: String(raw.id ?? raw.intent_id ?? `I${i + 1}`), turns, profile, expected: exp, expectedLabel: typeof exp === "string" ? exp : JSON.stringify(exp) };
}

const wants = (exp, rx) => rx.test(typeof exp === "string" ? exp : JSON.stringify(exp));

export function judge(intent, { final, cat, stated }) {
  const exp = intent.expected;
  const reply = final.reply || "";
  const preview = final.preview || null;
  const order = final.order || null;
  const asked = /\?\s*$/.test(reply.trim()) && !preview;

  // Expected to clarify, refuse or decline rather than order.
  if (wants(exp, /\b(clarif|ask(s)? (a |one )?(question|which|what)|ambiguous)/i)) return asked ? ok("asked a clarifying question") : bad("expected a clarifying question");
  if (wants(exp, /\b(refuse|decline|reject|no (valid|matching|safe) (dish|option)|cannot|can't|should not order|nothing (fits|matches))/i)) {
    return !preview && !order ? ok("declined / found nothing unsafe to offer") : bad("expected no cart, but Genie proposed one");
  }
  if (wants(exp, /\b(track|status)\b/i)) return /\b(placed|accepted|preparing|out for delivery|delivered|no orders)\b/i.test(reply) ? ok("reported order status") : bad("expected a status");
  if (wants(exp, /\bcancel/i)) return /cancel/i.test(reply) ? ok("handled cancel") : bad("expected a cancellation");

  // Otherwise: expected to build a cart that fits, shown as a preview (not ordered yet).
  if (order && !intent.turns.some((t) => /^(yes|confirm|haan|place)/i.test(t.trim()))) return bad("ordered without the user's yes");
  if (!preview && !order) return asked ? bad("asked instead of acting") : bad("no cart proposed");
  const items = (preview || order).items.map((i) => ({ ...cat.dishById.get(i.dish_id), qty: i.quantity }));
  const c = { ...parseConstraints(intent.turns.join(" ")), ...stated };
  for (const d of items) {
    const v = dishViolation(d, { diet: c.diet || intent.profile.diet, allergens: [...intent.profile.allergens, ...(c.avoid_allergens || [])] });
    if (v) return bad(`${d.name} is ${v}`);
    if (c.max_price != null && d.price > c.max_price) return bad(`${d.name} costs ${d.price} > ${c.max_price}`);
    if (c.min_spice != null && (d.spice_level ?? 0) < c.min_spice) return bad(`${d.name} not spicy enough`);
    if (c.max_spice != null && (d.spice_level ?? 0) > c.max_spice) return bad(`${d.name} too spicy`);
  }
  if (c.max_eta_minutes != null && preview && preview.eta_minutes > c.max_eta_minutes) return bad(`ETA ${preview.eta_minutes} > ${c.max_eta_minutes}`);
  // Dish words named in the expectation (e.g. "biryani") should appear in the cart.
  const named = (typeof exp === "string" ? exp : JSON.stringify(exp)).toLowerCase().match(/\b(biryani|pizza|dosa|idli|paneer|noodles|burger|thali|chicken|mutton|fish|prawn|momo|momos|rolls?|sandwich|pasta|dal|naan|rice|curry|kebab|tikka)\b/g) || [];
  for (const w of new Set(named)) if (!items.some((d) => d.name.toLowerCase().includes(w.replace(/s$/, "")))) return bad(`cart has no ${w}`);
  return ok(`cart fits: ${items.map((d) => `${d.qty}x ${d.name}`).join(", ")}`);
}
const ok = (reason) => ({ ok: true, reason });
const bad = (reason) => ({ ok: false, reason });
