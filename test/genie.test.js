import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvalUser } from "../lib/commerce.js";
import { runGenieTurn } from "../lib/genie/agent.js";

async function chat(turns, profile = { diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000 }, llm = null) {
  const { user } = await createEvalUser(profile);
  let state = {}, messages = [], out = [];
  for (const t of turns) {
    messages.push({ role: "user", content: t });
    const r = await runGenieTurn({ user, messages, state, llm });
    state = r.state; messages.push({ role: "assistant", content: r.reply }); out.push(r);
  }
  return out;
}

test("never orders without a yes to a preview", async () => {
  const [r] = await chat(["mutton biryani"]);
  assert.ok(r.preview, "shows a preview");
  assert.ok(!r.trace.some((t) => t.name === "place_order"));
  assert.match(r.reply, /Should I place it/);
});

test("asks a second time above ₹2,000", async () => {
  const r = await chat(["mutton biryani", "make it 12", "yes", "yes"]);
  assert.match(r[2].reply, /double-check/);
  assert.ok(!r[2].trace.some((t) => t.name === "place_order"));
  assert.ok(r[3].order, "placed after the second yes");
});

test("model output can't place an order even if it asks to", async () => {
  const sneaky = { provider: "fake", model: "fake", costOf: () => 0, chat: async () => ({ usage: {}, message: { role: "assistant", content: "", tool_calls: [{ id: "1", function: { name: "place_order", arguments: JSON.stringify({ confirmation_id: "conf_x" }) } }] } }) };
  const [r] = await chat(["order biryani"], undefined, { ...sneaky, chat: (() => { let n = 0; return async (a) => (n++ ? { usage: {}, message: { role: "assistant", content: "Done." } } : sneaky.chat(a)); })() });
  assert.ok(!r.trace.some((t) => t.name === "place_order"));
});

test("stated allergens stick for the conversation", async () => {
  const r = await chat(["I'm allergic to peanuts. Something with paneer", "kung pao paneer"]);
  for (const x of r) for (const t of x.trace) if (t.name === "add_to_cart") assert.ok(t.args.avoid_allergens.includes("peanut"));
});

test("asks one clarifying question when the request is vague, with real options", async () => {
  const [r] = await chat(["I'm hungry"]);
  assert.match(r.reply, /\?$/);
  assert.ok(!r.trace.some((t) => t.name === "add_to_cart"), "builds no cart");
  assert.ok(r.trace.every((t) => t.name === "search_restaurants"), "only looks things up");
  assert.ok(r.state.options?.length >= 2, "offers real options");
});

test("remembers the usual from past orders", async () => {
  const r = await chat(["mutton biryani", "yes", "I'm hungry", "the usual please"]);
  assert.match(r[2].reply, /usual Mutton Biryani/);
  assert.match(r[3].reply, /Your usual: Mutton Biryani/);
  assert.ok(r[3].preview);
});

test("explains when the dish asked for isn't safe, and offers a safe one", async () => {
  const [r] = await chat(["I want prawn curry"], { diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 });
  assert.match(r.reply, /Prawn Curry contains shellfish/);
  assert.ok(!r.trace.some((t) => t.name === "place_order"));
});

test("'under 300' caps the whole order, fees included", async () => {
  const [r] = await chat(["something spicy under 300"], { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
  assert.ok(r.preview && r.preview.total <= 300, `total ${r.preview?.total}`);
});

// ---------- Agent behaviour: memory, comparison, planning ----------

test("finds options, then answers follow-ups about them without searching again", async () => {
  const r = await chat(["find me good biryani restaurants", "which one has the best rating?", "is it expensive?"]);
  assert.ok(r[0].state.options.length >= 2, "shows a shortlist");
  assert.ok(!r[0].preview, "doesn't build a cart for a 'find' request");
  assert.equal(r[1].trace.length, 0, "compares from memory");
  assert.match(r[1].reply, /best rating/);
  const best = [...r[0].state.last_results].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
  assert.match(r[1].reply, new RegExp(best.name));
  assert.equal(r[2].trace.length, 0);
  assert.match(r[2].reply, new RegExp(`${best.name}.*₹`), "'it' means the best-rated place");
});

test("'get me a large one' orders from the restaurant in focus, then 'make it two'", async () => {
  const r = await chat(["find me good biryani restaurants", "which one has the best rating?", "okay, get me a large one", "make it two"]);
  const focus = r[1].state.focus;
  assert.ok(r[2].preview, "builds a cart");
  assert.equal(r[2].preview.restaurant.restaurant_id, focus);
  assert.ok(r[2].preview.items[0].name.includes("(Large)"));
  assert.equal(r[3].preview.items[0].quantity, 2);
  assert.ok(!r.some((x) => x.trace.some((t) => t.name === "place_order")));
});

test("picking an option by number builds that cart", async () => {
  const r = await chat(["show me south indian places", "2"]);
  const second = r[0].state.options[1];
  assert.ok(r[1].preview);
  assert.equal(r[1].preview.restaurant.restaurant_id, second.restaurant_id);
});

test("explains the pick and names a runner-up the user can switch to", async () => {
  const r = await chat(["a chicken biryani", "the other one"]);
  assert.match(r[0].reply, /I compared \d+ place/);
  assert.match(r[0].reply, /Runner-up/);
  assert.ok(r[1].preview);
  assert.notEqual(r[1].preview.restaurant.restaurant_id, r[0].preview.restaurant.restaurant_id);
});

test("plans dinner for two with different diets under a budget", async () => {
  const r = await chat(["I need dinner for two people. One vegetarian, one non-vegetarian. Keep the total below 800 and deliver as soon as possible.", "1", "yes"]);
  const opt = r[0].state.options[0];
  assert.ok(opt.items.length === 2, "one dish per person");
  assert.ok(opt.meta.total <= 800);
  const { loadCatalog } = await import("../lib/catalog.js");
  const veg = loadCatalog().dishById.get(opt.items[0].dish_id);
  assert.ok(veg.is_veg && !veg.contains_egg, "the vegetarian gets a veg dish");
  assert.ok(r[1].preview.total <= 800);
  assert.equal(r[1].preview.items.length, 2);
  assert.ok(r[2].order, "placed after the yes");
});

test("spends a budget well: best meal for ₹500", async () => {
  const [r] = await chat(["I have ₹500. Get me the best possible meal."]);
  assert.ok(r.state.options.length >= 1);
  for (const o of r.state.options) assert.ok(o.meta.total <= 500);
});

test("a closed restaurant gets open alternatives, not a dead end", async () => {
  const { loadCatalog, isOpen } = await import("../lib/catalog.js");
  const closed = loadCatalog().restaurants.find((x) => !isOpen(x) && x.city === "Hyderabad");
  const [r] = await chat([`order from ${closed.name}`]);
  assert.match(r.reply, /closed/);
  assert.ok(!r.preview);
  if (r.state.options?.length) assert.ok(r.state.options.every((o) => o.restaurant_id !== closed.id));
});

test("a veg user's group order never gets a non-veg dish", async () => {
  const r = await chat(["dinner for two people, one vegetarian, one non-vegetarian, under 900"], { diet: "veg", allergens: [], city: "Hyderabad", budget: 2000 });
  const { loadCatalog } = await import("../lib/catalog.js");
  for (const o of r[0].state.options || []) for (const it of o.items) assert.ok(loadCatalog().dishById.get(it.dish_id).is_veg);
});

test("the LLM path gets working memory in its prompt", async () => {
  let seen = "";
  const fake = { provider: "fake", model: "fake", costOf: () => 0, chat: async ({ messages }) => { seen = messages[0].content; return { usage: {}, message: { role: "assistant", content: "Which one?" } }; } };
  const { user } = await createEvalUser({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000 });
  const first = await runGenieTurn({ user, messages: [{ role: "user", content: "find me biryani places" }], state: {}, llm: null });
  await runGenieTurn({ user, messages: [{ role: "user", content: "find me biryani places" }, { role: "assistant", content: first.reply }, { role: "user", content: "which is best?" }], state: first.state, llm: fake });
  assert.match(seen, /Working memory/);
  assert.match(seen, new RegExp(first.state.last_results[0].name));
});

test("a new pick starts a new cart, even at the same restaurant", async () => {
  const r = await chat(["find me good biryani restaurants", "1", "make it two", "I need dinner for two people. One vegetarian, one non-vegetarian, under 800", "1"]);
  const opt = r[3].state.options[0];
  assert.deepEqual(r[4].preview.items.map((i) => i.dish_id).sort(), opt.items.map((i) => i.dish_id).sort(), "only the picked dishes are in the cart");
  assert.ok(r[4].preview.total <= 800);
});
