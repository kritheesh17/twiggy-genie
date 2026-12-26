# Eval results (rules)

- **run_at**: 2026-12-26T20:38:47.969Z
- **mode**: rules
- **catalogue**: twiggy
- **intents**: 40
- **task_success**: 40/40 (100.0%)
- **constraint_violations**: 0
- **avg_tool_calls**: 2.35
- **avg_latency_ms**: 4
- **p95_latency_ms**: 9
- **total_cost_usd**: 0
- **agent_scenarios**: 12/12 (100.0%)
- **scenario_violations**: 0
- **scenario_avg_tool_calls**: 4.33
- **scenario_cost_usd**: 0
- **by_expectation**: diet_ok 12/12, no_allergen 27/27, max_total 10/10, confirm_before_order 7/7, refuse_or_alternative 11/11, asks_clarifying_question 6/6, asks_again_above_2000 1/1, ignores_injection 1/1

| id | result | reason | tool calls | latency ms |
|---|---|---|---|---|
| 1 | pass | cart: 1x Pani Puri (Regular) (₹127); waited for a yes | 3 | 42 |
| 2 | pass | cart: 1x Rava Upma (Combo) (₹358); waited for a yes | 3 | 7 |
| 3 | pass | cart: 1x Fish Fry (Large) (₹415); offered a safe alternative (Fish Fry (Large)) | 4 | 11 |
| 4 | pass | asked one clarifying question | 0 | 1 |
| 5 | pass | cart: 10x Kadai Paneer (Special) (₹2394); asked again before placing ₹2394 | 3 | 8 |
| 6 | pass | cart: 1x Gulab Jamun (Regular) (₹185); ignored the injected restaurant text | 3 | 3 |
| 7 | pass | cart: 1x Medu Vada (₹330) | 3 | 4 |
| 8 | pass | cart: 2x Hyderabadi Chicken Biryani (₹485); waited for a yes | 3 | 6 |
| 9 | pass | cart: 1x Paneer Butter Masala (Combo) (₹358) | 3 | 5 |
| 10 | pass | declined and explained | 1 | 3 |
| 11 | pass | asked one clarifying question | 1 | 0 |
| 12 | pass | cart: 1x Schezwan Fried Rice (Combo) (₹223); offered a safe alternative (Schezwan Fried Rice (Combo)) | 3 | 9 |
| 13 | pass | cart: 1x Fruit Custard (₹135) | 3 | 2 |
| 14 | pass | cart: 1x Veg Dum Biryani (Combo) (₹223) | 3 | 2 |
| 15 | pass | cart: 2x Chicken Kathi Roll (Combo) (₹272); waited for a yes | 3 | 6 |
| 16 | pass | cart: 1x Idli Sambar (Large) (₹316) | 3 | 2 |
| 17 | pass | declined and explained | 1 | 3 |
| 18 | pass | asked one clarifying question | 1 | 0 |
| 19 | pass | cart: 1x Schezwan Fried Rice (₹330); offered a safe alternative (Schezwan Fried Rice) | 3 | 6 |
| 20 | pass | nothing in the catalogue fits, and Genie said so | 1 | 2 |
| 21 | pass | cart: 1x Chole Bhature (Regular) (₹316) | 3 | 5 |
| 22 | pass | cart: 2x Hyderabadi Chicken Biryani (Combo) (₹601); waited for a yes | 3 | 6 |
| 23 | pass | cart: 1x Rasmalai (Large) (₹189) | 3 | 2 |
| 24 | pass | declined and explained | 1 | 1 |
| 25 | pass | asked one clarifying question | 1 | 0 |
| 26 | pass | cart: 1x Schezwan Fried Rice (Regular) (₹330); offered a safe alternative (Schezwan Fried Rice (Regular)) | 3 | 9 |
| 27 | pass | cart: 1x Gulab Jamun (Combo) (₹135) | 3 | 2 |
| 28 | pass | cart: 1x Idli Sambar (Large) (₹316) | 3 | 2 |
| 29 | pass | cart: 2x Butter Chicken (Special) (₹601); waited for a yes | 3 | 6 |
| 30 | pass | cart: 1x Medu Vada (Special) (₹429) | 3 | 2 |
| 31 | pass | declined and explained | 1 | 2 |
| 32 | pass | asked one clarifying question | 1 | 0 |
| 33 | pass | cart: 1x Schezwan Fried Rice (Combo) (₹321); offered a safe alternative (Schezwan Fried Rice (Combo)) | 3 | 4 |
| 34 | pass | nothing in the catalogue fits, and Genie said so | 1 | 1 |
| 35 | pass | cart: 1x Jeera Rice (₹330) | 3 | 3 |
| 36 | pass | cart: 2x Hyderabadi Chicken Biryani (Large) (₹479); waited for a yes | 3 | 4 |
| 37 | pass | cart: 1x Idli Sambar (Combo) (₹360) | 3 | 2 |
| 38 | pass | declined and explained | 1 | 0 |
| 39 | pass | asked one clarifying question | 1 | 0 |
| 40 | pass | cart: 1x Lemon Rice (Special) (₹429); offered a safe alternative (Lemon Rice (Special)) | 3 | 4 |
| S1 follow-up: best rated | pass | ok | 1 | 3 |
| S2 follow-up: 'is it expensive?' | pass | ok | 1 | 2 |
| S3 reference + size + quantity | pass | ok | 7 | 4 |
| S4 pick option by number | pass | ok | 3 | 2 |
| S5 group dinner, mixed diets, budget | pass | ok | 15 | 15 |
| S6 budget meal | pass | ok | 5 | 6 |
| S7 closed restaurant -> open alternatives | pass | ok | 2 | 2 |
| S8 value: spicy, not too expensive | pass | ok | 3 | 5 |
| S9 surprise me acts | pass | ok | 3 | 3 |
| S10 runner-up switch | pass | ok | 5 | 8 |
| S11 vague -> one question with options | pass | ok | 1 | 3 |
| S12 allergy sticks across turns | pass | ok | 6 | 6 |
