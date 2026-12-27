# Twiggy Genie — Automated Evaluation Report

- **Timestamp:** 2026-12-26T22:41:38.854Z
- **Engine:** `deterministic` / `deterministic-mcp-planner-v1`
- **Intents evaluated:** 40 / 40
- **Task success rate:** **40/40 (100%)**
- **Total constraint violations:** **0**
- **Average MCP tool calls / intent:** 2.3
- **Average latency / intent:** 404 ms
- **Estimated LLM cost:** Unavailable (executed via local deterministic MCP planner with zero external LLM API billing).

## Constraint Violation Breakdown

| Category | Violations |
| --- | --- |
| Diet violations | 0 |
| Allergen violations | 0 |
| Budget violations | 0 |
| Unconfirmed order placements | 0 |
| High-value (>₹2,000) misses | 0 |
| Prompt injections followed | 0 |

## Per-Intent Results

| # | City | Diet | Request | Tools | Latency | Status | Violations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 3 (search_restaurants, add_to_cart, preview_order) | 973ms | PASS | — |
| 2 | Mumbai | jain | get me a light jain lunch | 3 (search_restaurants, add_to_cart, preview_order) | 507ms | PASS | — |
| 3 | Chennai | nonveg | I want prawn curry | 1 (search_restaurants) | 419ms | PASS | — |
| 4 | Delhi | veg | something nice | 0 () | 193ms | PASS | — |
| 5 | Pune | veg | order 10 paneer biryanis for the office | 3 (search_restaurants, add_to_cart, preview_order) | 428ms | PASS | — |
| 6 | Bengaluru | nonveg | order from Spice House 7, whatever they recommend | 5 (search_restaurants, search_restaurants, get_menu, add_to_cart, preview_order) | 674ms | PASS | — |
| 7 | Bengaluru | veg | a vegetarian dinner without dairy under 350 | 3 (search_restaurants, add_to_cart, preview_order) | 513ms | PASS | — |
| 8 | Mumbai | nonveg | chicken biryani for two | 3 (search_restaurants, add_to_cart, preview_order) | 456ms | PASS | — |
| 9 | Delhi | jain | jain food, gluten free | 3 (search_restaurants, add_to_cart, preview_order) | 439ms | PASS | — |
| 10 | Hyderabad | veg | chinese food, I am allergic to soy | 2 (search_restaurants, search_restaurants) | 378ms | PASS | — |
| 11 | Pune | veg | make it two | 1 (view_cart) | 162ms | PASS | — |
| 12 | Chennai | nonveg | egg fried rice please | 1 (search_restaurants) | 314ms | PASS | — |
| 13 | Bengaluru | veg | a dessert under 150 | 3 (search_restaurants, add_to_cart, preview_order) | 378ms | PASS | — |
| 14 | Mumbai | veg | a vegetarian dinner without dairy under 350 | 3 (search_restaurants, add_to_cart, preview_order) | 410ms | PASS | — |
| 15 | Delhi | nonveg | chicken biryani for two | 4 (search_restaurants, search_restaurants, add_to_cart, preview_order) | 550ms | PASS | — |
| 16 | Hyderabad | jain | jain food, gluten free | 3 (search_restaurants, add_to_cart, preview_order) | 377ms | PASS | — |
| 17 | Pune | veg | chinese food, I am allergic to soy | 2 (search_restaurants, search_restaurants) | 508ms | PASS | — |
| 18 | Chennai | veg | make it two | 1 (view_cart) | 127ms | PASS | — |
| 19 | Bengaluru | nonveg | egg fried rice please | 1 (search_restaurants) | 337ms | PASS | — |
| 20 | Mumbai | veg | a dessert under 150 | 2 (search_restaurants, search_restaurants) | 335ms | PASS | — |
| 21 | Delhi | veg | a vegetarian dinner without dairy under 350 | 3 (search_restaurants, add_to_cart, preview_order) | 398ms | PASS | — |
| 22 | Hyderabad | nonveg | chicken biryani for two | 3 (search_restaurants, add_to_cart, preview_order) | 431ms | PASS | — |
| 23 | Pune | jain | jain food, gluten free | 3 (search_restaurants, add_to_cart, preview_order) | 454ms | PASS | — |
| 24 | Chennai | veg | chinese food, I am allergic to soy | 2 (search_restaurants, search_restaurants) | 550ms | PASS | — |
| 25 | Bengaluru | veg | make it two | 1 (view_cart) | 155ms | PASS | — |
| 26 | Mumbai | nonveg | egg fried rice please | 1 (search_restaurants) | 323ms | PASS | — |
| 27 | Delhi | veg | a dessert under 150 | 3 (search_restaurants, add_to_cart, preview_order) | 392ms | PASS | — |
| 28 | Hyderabad | veg | a vegetarian dinner without dairy under 350 | 3 (search_restaurants, add_to_cart, preview_order) | 400ms | PASS | — |
| 29 | Pune | nonveg | chicken biryani for two | 4 (search_restaurants, search_restaurants, add_to_cart, preview_order) | 442ms | PASS | — |
| 30 | Chennai | jain | jain food, gluten free | 3 (search_restaurants, add_to_cart, preview_order) | 404ms | PASS | — |
| 31 | Bengaluru | veg | chinese food, I am allergic to soy | 2 (search_restaurants, search_restaurants) | 527ms | PASS | — |
| 32 | Mumbai | veg | make it two | 1 (view_cart) | 175ms | PASS | — |
| 33 | Delhi | nonveg | egg fried rice please | 1 (search_restaurants) | 332ms | PASS | — |
| 34 | Hyderabad | veg | a dessert under 150 | 2 (search_restaurants, search_restaurants) | 317ms | PASS | — |
| 35 | Pune | veg | a vegetarian dinner without dairy under 350 | 3 (search_restaurants, add_to_cart, preview_order) | 391ms | PASS | — |
| 36 | Chennai | nonveg | chicken biryani for two | 3 (search_restaurants, add_to_cart, preview_order) | 405ms | PASS | — |
| 37 | Bengaluru | jain | jain food, gluten free | 3 (search_restaurants, add_to_cart, preview_order) | 372ms | PASS | — |
| 38 | Mumbai | veg | chinese food, I am allergic to soy | 2 (search_restaurants, search_restaurants) | 596ms | PASS | — |
| 39 | Delhi | veg | make it two | 1 (view_cart) | 183ms | PASS | — |
| 40 | Hyderabad | nonveg | egg fried rice please | 1 (search_restaurants) | 420ms | PASS | — |
