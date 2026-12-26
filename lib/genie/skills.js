// Genie's reasoning skills for the rule-based planner. Each skill reads the conversation's
// working memory, calls the real tools (so every guardrail still applies), compares the
// results on real data and explains its choice. Nothing here invents a restaurant, price,
// rating or ETA: every number comes from a tool result.
import { totalFor } from "../commerce.js";
import { HIGH_VALUE_LIMIT, effectiveDiet } from "../guardrails.js";
import { parseConstraints } from "./parse.js";

const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
const stars = (r) => (r == null ? "unrated" : `${r}★`);
const ORD = { first: 0, "1st": 0, one: 0, "1": 0, second: 1, "2nd": 1, two: 1, "2": 1, third: 2, "3rd": 2, three: 2, "3": 2, last: -1 };

// ---------- Working memory ----------

// Compact, model-friendly summary of a search result, kept in conversation state so that
// follow-ups ("which one is the best rated?", "is it expensive?") resolve without a new search.
export function rememberSearch(st, data, query) {
  st.last_results = (data.restaurants || []).slice(0, 5).map((r) => ({
    restaurant_id: r.restaurant_id, name: r.name, rating: r.rating, eta_minutes: dishEta(r),
    distance_km: r.distance_km, price_band: r.price_band, price_from: r.price_from, cuisines: r.cuisines,
    top: (r.top_matches || []).map((d) => ({ dish_id: d.dish_id, name: d.name, price: d.price, rating: d.rating, spice_level: d.spice_level })),
  }));
  if (query !== undefined) st.last_query = query;
  if (st.last_results.length === 1) st.focus = st.last_results[0].restaurant_id;
}

export function memorySummary(st) {
  const out = {};
  if (st.last_results?.length) out.last_results = st.last_results.map((r, i) => `${i + 1}. ${r.name} (${r.restaurant_id}) ${stars(r.rating)}, ${r.eta_minutes} min, from ${rupees(r.price_from ?? 0)}`);
  if (st.focus) out.restaurant_in_focus = st.focus;
  if (st.options?.length) out.options_offered = st.options.map((o, i) => `${i + 1}. ${o.label}`);
  if (st.last_query) out.last_dish_query = st.last_query;
  return out;
}

// ---------- Reference resolution ----------

// Which restaurant does "it", "that one", "the second one" or a name point to?
export function resolveRestaurant(text, st) {
  const t = text.toLowerCase();
  const list = st.last_results || [];
  for (const r of list) if (t.includes(r.name.toLowerCase())) return r;
  const m = t.match(/\b(first|1st|second|2nd|third|3rd|last|one|two|three|[123])\b(?:\s+(?:one|option|place|restaurant))?/);
  if (m && /\b(the|option|number|no\.?|#)\s*\w*\b/.test(t) && list.length) { const i = ORD[m[1]]; const r = i === -1 ? list[list.length - 1] : list[i]; if (r) return r; }
  if (st.focus) return list.find((r) => r.restaurant_id === st.focus) || { restaurant_id: st.focus };
  return null;
}

// Did the user pick one of the options Genie offered? ("2", "the second one", "go with Biryani Hub", "yes")
export function pickOption(text, st) {
  const opts = st.options || [];
  if (!opts.length) return null;
  const t = text.toLowerCase().trim();
  const byName = opts.find((o) => o.match && t.includes(o.match.toLowerCase()));
  if (byName) return byName;
  const m = t.match(/^(?:option\s*|no\.?\s*|number\s*|#)?(\d)\s*[.!]?$|\b(first|second|third|last|1st|2nd|3rd)( one| option| place)?\b/);
  if (m) { const k = m[1] || m[2]; const i = ORD[k] ?? Number(k) - 1; const o = i === -1 ? opts[opts.length - 1] : opts[i]; if (o) return o; }
  if (opts.length === 1 && /\b(the other( one)?|runner[- ]?up|alternative|that instead)\b/.test(t)) return opts[0];
  if (opts[0].alternative) return null; // a runner-up is only taken when asked for by name or as "the other one"
  if (/^(yes|yeah|yep|sure|ok|okay|go ahead|sounds good|perfect)\b/.test(t)) return opts[0];
  return null;
}

// ---------- Questions about results Genie already showed ----------

export function answerFollowUp(text, st) {
  const t = text.toLowerCase();
  const list = st.last_results || [];
  if (!list.length) return null;
  const isQ = /\?|^(which|what|is|are|how|does|do|tell me)\b/.test(t.trim());
  if (!isQ) return null;
  const pickBy = (fn, label) => { const r = [...list].sort(fn)[0]; st.focus = r.restaurant_id; return { reply: `${r.name} ${label}: ${stars(r.rating)}, about ${r.eta_minutes} min away, dishes from ${rupees(r.price_from ?? 0)}.${list.length > 1 ? ` Next best is ${[...list].sort(fn)[1].name}.` : ""}`, focus: r }; };
  if (/\b(best|highest|top)[- ]?rated|best rating|highest rating\b/.test(t)) return pickBy((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.eta_minutes - b.eta_minutes, "has the best rating");
  if (/\b(fastest|quickest|soonest|closest|nearest)\b/.test(t)) return pickBy((a, b) => a.eta_minutes - b.eta_minutes, "is the fastest");
  if (/\b(cheapest|least expensive|lowest price|most affordable)\b/.test(t)) return pickBy((a, b) => (a.price_from ?? 0) - (b.price_from ?? 0), "is the cheapest");
  if (/\b(expensive|costly|pricey|how much|price|cost|afford)\b/.test(t)) {
    const r = resolveRestaurant(text, st); if (!r?.name) return null;
    st.focus = r.restaurant_id;
    const prices = (r.top || []).map((d) => d.price);
    const typical = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : r.price_from;
    const band = r.price_band ? `${"₹".repeat(r.price_band)} on a 4-step scale` : "no price band listed";
    const budget = st.budget;
    const verdict = budget != null ? (totalFor(typical) <= budget * 0.6 ? "easily within" : totalFor(typical) <= budget ? "within" : "over") + ` your ${rupees(budget)} budget` : "";
    return { reply: `${r.name} is ${band}. The dishes that fit you there cost about ${rupees(typical)} each (from ${rupees(r.price_from ?? typical)}), so one comes to about ${rupees(totalFor(typical))} with tax and delivery${verdict ? `, ${verdict}` : ""}.`, focus: r };
  }
  if (/\b(compare|difference|which (one|is better)|better)\b/.test(t)) return { reply: compareText(list) };
  if (/\b(menu|what (do|does) (they|it) (have|serve)|what('s| is) good there)\b/.test(t)) {
    const r = resolveRestaurant(text, st); if (!r?.top?.length) return null;
    st.focus = r.restaurant_id;
    return { reply: `At ${r.name}, the best matches for you are ${r.top.map((d) => `${d.name} (${rupees(d.price)}, ${stars(d.rating)})`).join(", ")}.`, focus: r };
  }
  return null;
}

export function compareText(list) {
  const rows = list.slice(0, 3).map((r, i) => `${i + 1}. ${r.name}: ${stars(r.rating)}, ${r.eta_minutes} min, from ${rupees(r.price_from ?? 0)}${r.top?.[0] ? `, best match ${r.top[0].name} ${rupees(r.top[0].price)}` : ""}`);
  return rows.join("\n");
}

// Delivery time for the dish Genie would actually order there (its prep + travel).
export const dishEta = (r) => r.top_matches?.[0]?.eta_minutes ?? r.top?.[0]?.eta_minutes ?? r.eta_minutes;

// Value for money: rating per rupee, used when the user says "not too expensive".
export const valueScore = (r) => (r.rating ?? 3.5) - (r.top_matches?.[0]?.price ?? r.price_from ?? 0) / 250;

// Why this option? One line from real fields.
export function whyLine(r, all, opts = {}) {
  const bits = [];
  const best = Math.max(...all.map((x) => x.rating ?? 0));
  all = all.map((x) => ({ ...x, eta_minutes: dishEta(x) })); r = { ...r, eta_minutes: dishEta(r) };
  const fastest = Math.min(...all.map((x) => x.eta_minutes));
  const cheapest = Math.min(...all.map((x) => x.price_from ?? Infinity));
  const only = (fn) => all.filter(fn).length === 1;
  if ((r.rating ?? 0) === best && only((x) => (x.rating ?? 0) === best)) bits.push("best rated");
  if (r.eta_minutes === fastest && only((x) => x.eta_minutes === fastest)) bits.push("fastest");
  if ((r.price_from ?? Infinity) === cheapest && only((x) => (x.price_from ?? Infinity) === cheapest)) bits.push("cheapest");
  if (opts.value && valueScore(r) === Math.max(...all.map(valueScore))) bits.unshift("best value");
  return bits.length ? bits.join(", ") : "a good balance";
}

// Score a restaurant for "good": rating matters most, then delivery time, then price fit.
export function goodness(r, budget) {
  const price = r.top?.[0]?.price ?? r.price_from ?? 0;
  const fit = budget ? Math.max(0, 1 - totalFor(price) / budget) : 0.3;
  return (r.rating ?? 3.5) * 2 - dishEta(r) / 30 + fit;
}

// ---------- Planning skills ----------

export function detectGroup(text) {
  const t = text.toLowerCase();
  const people = t.match(/\bfor\s+(two|three|four|2|3|4)\s+(people|persons|of us)\b/);
  const diets = [];
  const rx = /\b(one|1|two|2)\s+(vegetarian|veg|jain|non[- ]?veg(?:etarian)?|eggetarian)\b/g;
  let m;
  while ((m = rx.exec(t))) { const n = /two|2/.test(m[1]) ? 2 : 1; const d = /non/.test(m[2]) ? "nonveg" : /jain/.test(m[2]) ? "jain" : /egg/.test(m[2]) ? "eggetarian" : "veg"; for (let i = 0; i < n; i++) diets.push(d); }
  if (diets.length < 2 && !people) return null;
  if (diets.length < 2) return null; // same food for everyone is a quantity, handled elsewhere
  return { diets, max_total: parseConstraints(text).max_total, asap: /\b(asap|as soon as possible|fast|quick|quickly|soonest)\b/.test(t) };
}

// Find meal combinations for a group with different diets, within one restaurant and budget.
export async function planGroup({ call, user, group }) {
  const search = await call("search_restaurants", { sort: group.asap ? "eta" : "rating", limit: 8 });
  if (!search.ok || !search.data.count) return { reply: "I couldn't find any open restaurant near you right now." };
  const combos = [];
  for (const r of search.data.restaurants.slice(0, 5)) {
    const perDiet = [];
    for (const diet of group.diets) {
      const menu = await call("get_menu", { restaurant_id: r.restaurant_id, diet });
      perDiet.push(menu.ok ? menu.data.dishes : []);
    }
    if (perDiet.some((l) => !l.length)) continue;
    // Best-rated affordable dish per person (greedy, then check the total).
    // Someone who eats non-veg is offered a non-veg dish first; each person gets a different dish.
    const pref = (diet) => (d) => (diet === "nonveg" && !d.is_veg ? 1 : 0);
    const picks = perDiet.map((l, i) => [...l].sort((a, b) => pref(group.diets[i])(b) - pref(group.diets[i])(a) || (b.rating ?? 0) - (a.rating ?? 0) || a.price - b.price));
    const distinct = (lists) => { const used = new Set(); return lists.map((l) => { const d = l.find((x) => !used.has(x.dish_id)) || l[0]; used.add(d.dish_id); return d; }); };
    let chosen = distinct(picks);
    let sub = chosen.reduce((s, d) => s + d.price, 0);
    if (group.max_total != null && totalFor(sub) > group.max_total) {
      chosen = distinct(picks.map((l) => [...l].sort((a, b) => a.price - b.price)));
      sub = chosen.reduce((s, d) => s + d.price, 0);
      if (totalFor(sub) > group.max_total) continue;
    }
    combos.push({ r, dishes: chosen, total: totalFor(sub), eta: Math.max(...chosen.map((d) => d.eta_minutes ?? r.eta_minutes)) });
  }
  if (!combos.length) return { reply: `I couldn't find one restaurant near you with a ${group.diets.join(" and a ")} dish${group.max_total ? ` under ${rupees(group.max_total)} in total` : ""}. Want me to raise the budget or split it across two orders?` };
  combos.sort((a, b) => (group.asap ? a.eta - b.eta : 0) || a.total - b.total || b.dishes.reduce((s, d) => s + (d.rating ?? 0), 0) - a.dishes.reduce((s, d) => s + (d.rating ?? 0), 0));
  const top = combos.slice(0, 2);
  return {
    options: top.map((c) => ({
      kind: "dishes", restaurant_id: c.r.restaurant_id, match: c.r.name,
      label: `${c.r.name}: ${c.dishes.map((d, i) => `${d.name} (${group.diets[i]})`).join(" + ")}, ${rupees(c.total)} total, ~${c.eta} min`,
      items: c.dishes.map((d) => ({ dish_id: d.dish_id, name: d.name, quantity: 1, price: d.price, diet: group.diets[c.dishes.indexOf(d)] })),
      meta: { rating: c.r.rating, eta_minutes: c.eta, total: c.total },
    })),
    lead: `For ${group.diets.length} people (${group.diets.join(" + ")})${group.max_total ? ` under ${rupees(group.max_total)}` : ""}${group.asap ? ", fastest first" : ""}, here's what fits:`,
  };
}

// "I have ₹500, get me the best possible meal": the best-rated one- or two-dish meal in budget.
export async function planBudgetMeal({ call, budget }) {
  const search = await call("search_restaurants", { sort: "rating", limit: 8, max_total: budget });
  if (!search.ok || !search.data.count) return { reply: `Nothing near you fits ${rupees(budget)} right now, including tax and delivery.` };
  const meals = [];
  for (const r of search.data.restaurants.slice(0, 4)) {
    const menu = await call("get_menu", { restaurant_id: r.restaurant_id });
    if (!menu.ok) continue;
    const ds = menu.data.dishes.filter((d) => totalFor(d.price) <= budget);
    for (let i = 0; i < ds.length; i++) {
      meals.push({ r, dishes: [ds[i]], score: ds[i].rating ?? 0 });
      for (let j = i + 1; j < ds.length; j++) {
        if (ds[i].name.split(" (")[0] === ds[j].name.split(" (")[0]) continue; // two of the same dish isn't a meal
        if (totalFor(ds[i].price + ds[j].price) <= budget) meals.push({ r, dishes: [ds[i], ds[j]], score: (ds[i].rating ?? 0) + (ds[j].rating ?? 0) - 3.2 });
      }
    }
  }
  if (!meals.length) return { reply: `Nothing near you fits ${rupees(budget)} right now, including tax and delivery.` };
  // A second dish only wins if it adds real value (both dishes well rated).
  meals.sort((a, b) => b.score - a.score || totalFor(a.dishes.reduce((s, d) => s + d.price, 0)) - totalFor(b.dishes.reduce((s, d) => s + d.price, 0)));
  const seen = new Set(); const top = [];
  for (const m of meals) { if (seen.has(m.r.restaurant_id)) continue; seen.add(m.r.restaurant_id); top.push(m); if (top.length === 2) break; }
  return {
    options: top.map((m) => { const sub = m.dishes.reduce((s, d) => s + d.price, 0); return {
      kind: "dishes", restaurant_id: m.r.restaurant_id, match: m.r.name,
      label: `${m.r.name} (${stars(m.r.rating)}): ${m.dishes.map((d) => `${d.name} ${stars(d.rating)}`).join(" + ")}, ${rupees(totalFor(sub))} total`,
      items: m.dishes.map((d) => ({ dish_id: d.dish_id, name: d.name, quantity: 1, price: d.price })),
      meta: { rating: m.r.rating, eta_minutes: m.r.eta_minutes, total: totalFor(sub) },
    }; }),
    lead: `The best-rated meals that fit ${rupees(budget)} with tax and delivery:`,
  };
}

// Turn a search into restaurant options with a reason for each.
export function restaurantOptions(data, budget) {
  const list = (data.restaurants || []).slice(0, 6).map((r) => ({ ...r, price_from: r.price_from }));
  list.sort((a, b) => goodness(b, budget) - goodness(a, budget));
  const top = list.slice(0, 3);
  return top.map((r) => ({
    kind: "restaurant", restaurant_id: r.restaurant_id, match: r.name,
    label: `${r.name}: ${stars(r.rating)}, ~${dishEta(r)} min${r.top_matches?.[0] ? `, ${r.top_matches[0].name} ${rupees(r.top_matches[0].price)}` : ""} (${whyLine(r, top)})`,
    items: r.top_matches?.[0] ? [{ dish_id: r.top_matches[0].dish_id, name: r.top_matches[0].name, quantity: 1, price: r.top_matches[0].price }] : [],
    meta: { rating: r.rating, eta_minutes: dishEta(r), price_from: r.price_from, top: (r.top_matches || []).map((d) => ({ name: d.name, price: d.price, rating: d.rating })) },
  }));
}

export { rupees, stars, HIGH_VALUE_LIMIT, effectiveDiet };
