# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

Twiggy Genie is three pieces:

- **Twiggy Commerce API**: restaurants, menus, carts and orders, with an order-status simulator, seeded from the provided dataset.
- **Twiggy MCP server**: a remote MCP server (Streamable HTTP) at `/mcp`, authenticated per user with a bearer token.
- **Genie**: Twiggy's own web agent with streaming chat, a visible tool-call trace and a live cart panel. It uses the same tools as the MCP server.

Live: `LIVE_URL` · MCP endpoint: `LIVE_URL/mcp`

See [ARCHITECTURE.md](ARCHITECTURE.md) for the diagram, data model and trade-offs.

## Get a test token (for automated tests and MCP clients)

```bash
curl -X POST LIVE_URL/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"tg_..."}
```

Each call creates a fresh user with that profile. Use the token as `Authorization: Bearer <token>` on `/mcp`. `diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`.

## MCP tools

| Tool | What it does |
|---|---|
| `search_restaurants` | Open restaurants with dishes that fit the user's diet and allergens. Filters: text, cuisine, max price, spice, rating, max ETA, city, sort. |
| `get_menu` | A restaurant's menu, showing only dishes the user can eat; hidden dishes are listed with the reason. |
| `add_to_cart` | Sets a dish's quantity in the cart (0 removes). Refuses allergen or diet violations and closed restaurants. |
| `view_cart` | Cart, totals, ETA and warnings (over budget, above ₹2,000, closed). |
| `preview_order` | Final bill plus a `confirmation_id` that expires in 10 minutes. |
| `place_order` | Needs a valid, unexpired, unused `confirmation_id` for the exact cart. Above ₹2,000 also needs `acknowledge_high_value=true`; over budget needs `acknowledge_over_budget=true`. |
| `track_order` | PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED (or CANCELLED). |
| `cancel_order` | Allowed until the restaurant starts preparing. |

All tools have typed input and output schemas (zod, published as JSON Schema). Errors come back as `isError` results with a code, such as `GUARDRAIL_BLOCKED`, `INVALID_CONFIRMATION`, `CART_CHANGED` or `RESTAURANT_CLOSED`.

### Connect a real MCP client

**MCP Inspector**: `npx @modelcontextprotocol/inspector`, choose *Streamable HTTP*, URL `LIVE_URL/mcp`, and add the header `Authorization: Bearer <token>`.

**Cursor** (`~/.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "LIVE_URL/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Claude Desktop** (`claude_desktop_config.json`, through the `mcp-remote` bridge):

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["mcp-remote", "LIVE_URL/mcp", "--header", "Authorization: Bearer <token>"] } } }
```

## Test logins (web app)

| Email | Profile |
|---|---|
| `demo.veg@twiggy.test` | Vegetarian, peanut allergy, Bengaluru, ₹500 budget |
| `demo.jain@twiggy.test` | Jain, dairy-free, Mumbai, ₹400 budget |
| `demo.nonveg@twiggy.test` | Non-veg, Hyderabad, ₹800 budget |

Password for all three: `twiggy-demo-2026`. You can also sign up, or use **Try a demo account** on the login page.

## Feature status

| | Requirement | Status |
|---|---|---|
| M1 | Sign up, log in, profile (address, diet, allergens, budget), per-user carts and orders | Done |
| M2 | Search filters (cuisine, veg, price, rating, ETA = prep + distance-based travel), menus, carts, lifecycle simulator, closed restaurants can't take orders | Done |
| M3 | MCP server with the 8 tools, typed schemas, per-user auth, preview → confirmation id → place | Done |
| M4 | Genie: multi-turn edits ("make it two", "swap the paneer for something less spicy"), one clarifying question when vague, preview and wait for "yes" | Done |
| M5 | Guardrails in code: allergens, diet, ask again above ₹2,000, ignore injected restaurant text | Done |
| M6 | Eval script over the sample intents with success, violations, tool calls, latency, cost | Done (results below) |
| G1 | Streaming replies with a readable tool-call trace | Done (server-sent events) |
| G2 | Preference memory from past orders ("your usual from …?") | Done |
| G3 | Live order tracking pushed to the chat | Done (server-sent events) |

## Guardrails (in code, not just the prompt)

- **Allergens and diet**: checked in `search_restaurants`, `get_menu`, `add_to_cart`, and again in `preview_order` and `place_order`. A request can tighten a diet but never loosen the profile's. Allergen synonyms are normalised (groundnut → peanut, paneer → dairy).
- **Confirmation**: `place_order` only accepts a confirmation id made by `preview_order` for this user and this exact cart, within 10 minutes, once. Genie's model is never given `place_order`: Genie places the order itself after the user says yes.
- **Above ₹2,000**: Genie asks a second time, and the server requires `acknowledge_high_value=true`.
- **Prompt injection**: restaurant and dish descriptions are untrusted, so free-text descriptions are never returned by the tools. Listings that tried to instruct an AI carry a `safety_notice` instead. Sentences that look like instructions are also stripped when the catalogue loads.
- **Budget**: search never offers a single dish that costs more than the user's whole budget. A cart over budget shows a warning, and `place_order` needs `acknowledge_over_budget=true`.

## Evals

```bash
npm run eval                 # every sample intent, end to end (LLM if a key is set)
npm run eval -- --limit 25   # first 25
npm run eval -- --rules      # force the rule-based planner
```

Each intent gets a fresh user with its profile and runs through Genie, the tools and the store, exactly as in production. The script reports task success, constraint violations (any unsafe dish that reached the cart, or a high-value order without a second yes), average tool calls, latency and LLM cost. Results are written to `eval/results/`.

EVAL_RESULTS

## Run it locally

```bash
npm install
cp .env.example .env          # optional: DATABASE_URL, GEMINI_API_KEY
npm start                     # http://localhost:3000, MCP at http://localhost:3000/mcp
npm test                      # unit tests + MCP end-to-end tests with the official client
```

Without `DATABASE_URL`, data is kept in memory. Without an LLM key, Genie uses its rule-based planner.

## Environment

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres (Neon, Supabase or any). Tables are created on first use. |
| `AUTH_SECRET` | Signs tokens. If unset, derived from `DATABASE_URL`. |
| `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY` | Genie's model (first one set wins). `LLM_MODEL` overrides the model. |
| `SIM_SPEED` | Speeds up the order simulator for demos (e.g. `10`). |

## Deploy

Vercel: import the repo, no build step. Add `DATABASE_URL` (Vercel Storage → Neon works) and an LLM key. `vercel.json` routes `/mcp` and `/api/*` to two functions.

## REST API

`POST /api/auth/signup`, `POST /api/auth/login`, `GET|PUT /api/me`, `GET /api/restaurants`, `GET /api/restaurants/:id/menu`, `GET /api/cart`, `POST /api/cart/items`, `DELETE /api/cart`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `GET /api/orders/:id/stream` (SSE), `POST /api/chat` (SSE), `GET /api/health`.

## AI usage log

Round 2 allows any AI tool. This is where and how AI was used.

| Where | AI used for | How it was checked |
|---|---|---|
| Whole codebase | Claude (an AI assistant) wrote first drafts of the service layer, MCP server, Genie agent, UI, tests and docs. | Every module has tests (`npm test`), including an end-to-end MCP test with the official client; the eval script runs the sample intents. |
| Guardrails | AI proposed the allergen synonym list and injection patterns. | Unit tests in `test/guardrails.test.js`; the injected restaurants in the dataset are checked by the eval. |
| Genie planning | An LLM (Gemini by default) picks dishes and calls tools at runtime. | It never gets `place_order`; constraints are re-applied in code on every call; the rule-based planner is the fallback. |
| Not used for | Money and safety decisions. | Confirmation ids, the ₹2,000 second check, allergen and diet rules are fixed code paths. |

Eval failures that changed the design:

- "Get me a pizza, I'm Jain" first returned fries from a pizza restaurant, because a restaurant-name match counted every dish as a match. Search now ranks dish-name matches above cuisine matches, and Genie says when a named dish can't be found instead of picking something else.
- "Spicy veg food" was read as a lasting dietary identity, so a later "mutton biryani" request got a veg biryani. Genie now keeps a diet for the whole chat only when the user says it about themselves ("I'm vegetarian"); otherwise it applies to that request only. Allergens always persist.
- A bare "yes" with nothing waiting started a new search. Genie now answers that nothing is waiting for confirmation.
