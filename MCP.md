# Twiggy Genie — MCP Server Integration Guide

- **Transport:** Remote Streamable HTTP (stateless per-request, official `@modelcontextprotocol/sdk`)
- **Endpoint:** `POST /mcp` (local: `http://localhost:4000/mcp`)
- **Authentication:** `Authorization: Bearer <TOKEN>` (required on every request; unauthenticated/invalid tokens receive HTTP `401`).

## Obtain a Bearer Token

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{ "token": "<BEARER_TOKEN>" }
```

## Client Configurations

### Claude Desktop / Cursor
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <BEARER_TOKEN>"
      }
    }
  }
}
```

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
Select **Streamable HTTP**, set URL to `http://localhost:4000/mcp`, and add header `Authorization: Bearer <BEARER_TOKEN>`.

## Exposed Tools (Exact 8)

1. **`search_restaurants`**
   - Inputs: `query?`, `city?`, `cuisine?`, `diet?` (narrow-only), `max_price?`, `max_total?`, `min_rating?`, `max_eta_minutes?`, `min_spice_level?`, `max_spice_level?`, `exclude_allergens?`, `only_open?`, `include_dishes?`, `limit?`.
   - Output: Sanitized restaurants with `security_flags`, Haversine travel ETA, and matching safe dishes.
2. **`get_menu`**
   - Inputs: `restaurant_id` (e.g. `R001`), `include_unavailable?`, `filter_safe_only?`.
   - Output: Restaurant info, `security_flags`, and dish list with `is_compatible_with_profile` and `incompatibility_reason`.
3. **`add_to_cart`**
   - Inputs: `dish_id` (e.g. `D0001`), `quantity` (integer `1..50`), `mode?` (`"add" | "set" | "remove"`), `clear_existing?`.
   - Guardrails: Blocks closed restaurants (`RESTAURANT_CLOSED`), unavailable dishes (`DISH_UNAVAILABLE`), diet violations (`DIET_VIOLATION`), allergen matches (`ALLERGEN_VIOLATION`), and missing allergen metadata (`ALLERGEN_METADATA_MISSING`). Invalidates pending confirmation IDs.
4. **`view_cart`**
   - Inputs: `{}`
   - Output: Current user's cart, restaurant, items, authoritative pricing breakdown, and ETA.
5. **`preview_order`**
   - Inputs: `delivery_address?`
   - Output: Cryptographic single-use `confirmation_id` (`conf_...`), expiry (`expires_at`, 10m TTL), pricing, ETA, `restrictions_verified`, and `requires_high_value_approval` (`true` when `total_amount > 2000`).
6. **`place_order`**
   - Inputs: `confirmation_id`, `confirm_high_value?`, `idempotency_key?`
   - Enforcement: Atomic conditional consumption in PostgreSQL; validates ownership, expiry, single-use state, cart fingerprint, pricing fingerprint, open restaurant, dish availability, diet, allergens, and high-value approval (`> ₹2,000`).
7. **`track_order`**
   - Inputs: `order_id`
   - Output: Current status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` or `CANCELLED`), items, ETA, and status history timestamps. Owned orders only.
8. **`cancel_order`**
   - Inputs: `order_id`, `reason?`
   - Output: Cancellation confirmation; blocks `OUT_FOR_DELIVERY`, `DELIVERED`, and already `CANCELLED` orders (`ORDER_NOT_CANCELLABLE`).
