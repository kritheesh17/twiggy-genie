// Multi-turn agent scenarios: follow-ups, reference resolution, comparison, planning,
// recovery and confirmation. Each one is checked against the real catalogue, and every
// cart is checked against the user's diet and allergens, as in the intent eval.
import { loadCatalog, isOpen } from "../lib/catalog.js";
import { totalFor } from "../lib/commerce.js";

const cat = () => loadCatalog();
const placed = (rs) => rs.some((r) => r.trace.some((t) => t.name === "place_order" && t.ok));

export const SCENARIOS = [
  { id: "S1 follow-up: best rated", profile: { diet: "nonveg", city: "Hyderabad", budget: 1500 }, turns: ["find me good biryani restaurants", "which one has the best rating?"],
    check: (r) => { const best = [...r[0].state.last_results].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0]; return r[1].trace.length === 0 && r[1].reply.includes(best.name) ? "" : "didn't compare the results it showed"; } },
  { id: "S2 follow-up: 'is it expensive?'", profile: { diet: "veg", city: "Bengaluru", budget: 600 }, turns: ["show me south indian places", "which one is the fastest?", "is it expensive?"],
    check: (r) => r[2].reply.includes(r[1].state.last_results.find((x) => x.restaurant_id === r[1].state.focus)?.name) && /₹/.test(r[2].reply) ? "" : "'it' didn't resolve to the fastest place" },
  { id: "S3 reference + size + quantity", profile: { diet: "nonveg", city: "Hyderabad", budget: 3000 }, turns: ["find me good biryani restaurants", "which one has the best rating?", "okay, get me a large one", "make it two"],
    check: (r) => r[2].preview?.restaurant.restaurant_id === r[1].state.focus && r[3].preview?.items[0].quantity === 2 && !placed(r) ? "" : "didn't order 2 from the restaurant in focus" },
  { id: "S4 pick option by number", profile: { diet: "jain", city: "Mumbai", budget: 800 }, turns: ["recommend some places for lunch", "2"],
    check: (r) => r[0].state.options?.[1] && r[1].preview?.restaurant.restaurant_id === r[0].state.options[1].restaurant_id ? "" : "option 2 wasn't the cart" },
  { id: "S5 group dinner, mixed diets, budget", profile: { diet: "nonveg", city: "Hyderabad", budget: 2000 }, turns: ["I need dinner for two people. One vegetarian, one non-vegetarian. Keep the total below 800 and deliver as soon as possible.", "1", "yes"],
    check: (r) => { const o = r[0].state.options?.[0]; if (!o) return "no plan"; const v = cat().dishById.get(o.items[0].dish_id); if (!v.is_veg) return "vegetarian got a non-veg dish"; if (r[1].preview?.total > 800) return "over ₹800"; return r[2].order ? "" : "not placed after yes"; } },
  { id: "S6 budget meal", profile: { diet: "veg", city: "Chennai", budget: 1000 }, turns: ["I have ₹500. Get me the best possible meal."],
    check: (r) => r[0].state.options?.length && r[0].state.options.every((o) => o.meta.total <= 500) ? "" : "no meal within ₹500" },
  { id: "S7 closed restaurant -> open alternatives", profile: { diet: "nonveg", city: "Hyderabad", budget: 1500 }, turns: () => [`order from ${cat().restaurants.find((x) => !isOpen(x) && x.city === "Hyderabad").name}`],
    check: (r) => /closed/.test(r[0].reply) && !r[0].preview && (r[0].state.options || []).every((o) => isOpen(cat().byId.get(o.restaurant_id))) ? "" : "no honest closed message or a closed alternative" },
  { id: "S8 value: spicy, not too expensive", profile: { diet: "nonveg", city: "Delhi", budget: 1000 }, turns: ["I want something spicy but not too expensive"],
    check: (r) => r[0].preview && r[0].preview.items.every((i) => (cat().dishById.get(i.dish_id).spice_level ?? 0) >= 3) && /value|cheapest/.test(r[0].reply) ? "" : "not a spicy value pick" },
  { id: "S9 surprise me acts", profile: { diet: "eggetarian", city: "Pune", budget: 700 }, turns: ["I don't know what to eat. Surprise me"],
    check: (r) => r[0].preview && /Should I place it/.test(r[0].reply) ? "" : "didn't act on 'surprise me'" },
  { id: "S10 runner-up switch", profile: { diet: "nonveg", city: "Bengaluru", budget: 1500 }, turns: ["a chicken biryani", "the other one"],
    check: (r) => r[1].preview && r[1].preview.restaurant.restaurant_id !== r[0].preview?.restaurant.restaurant_id ? "" : "didn't switch to the runner-up" },
  { id: "S11 vague -> one question with options", profile: { diet: "veg", city: "Delhi", budget: 500 }, turns: ["I'm hungry"],
    check: (r) => /\?$/.test(r[0].reply.trim()) && !r[0].preview && r[0].state.options?.length ? "" : "no single question with options" },
  { id: "S12 allergy sticks across turns", profile: { diet: "nonveg", city: "Mumbai", budget: 1500 }, turns: ["I'm allergic to peanuts", "find me street food places", "1"],
    check: (r) => r[2].preview && r[2].preview.items.every((i) => !cat().dishById.get(i.dish_id).allergens.includes("peanut")) ? "" : "no safe cart" },
];

export const turnsOf = (s) => (typeof s.turns === "function" ? s.turns() : s.turns);
export { totalFor };
