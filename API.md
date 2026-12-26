# Twiggy Genie — REST API Reference

Base URL (local): `http://localhost:4000`

All authenticated routes accept `Authorization: Bearer <token>`. SSE endpoints additionally accept `?token=<token>` for browser `EventSource` compatibility.

## Evaluation Contract (Required)

### `POST /api/eval/token`
Creates a **fresh, isolated user** and profile in PostgreSQL and returns a JWT usable directly as the `/mcp` bearer token.

Request body:
```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```
Supported `diet`: `"veg" | "jain" | "eggetarian" | "nonveg"`.

Response (`200 OK`):
```json
{ "token": "eyJhbGciOiJIUzI1NiIs..." }
```

## Authentication & Profile
- `POST /api/auth/signup` — Register user, create profile, issue access JWT + httpOnly rotating refresh cookie.
- `POST /api/auth/login` — Authenticate with email/password.
- `POST /api/auth/refresh` — Rotate refresh token and issue fresh access token.
- `POST /api/auth/logout` — Revoke refresh token cookie.
- `GET /api/auth/me` — Return authenticated user & profile.
- `GET /api/profile` / `PUT /api/profile` — Read/update name, address, city, lat/lng, diet, allergens, defaultBudget.

## Restaurants & Dishes
- `GET /api/public/catalog-stats` — Public catalogue summary counts (no PII).
- `GET /api/restaurants` — Query params: `q`, `city`, `cuisine`, `diet`, `maxPrice`, `maxTotal`, `minRating`, `maxEta`, `minSpice`, `maxSpice`, `onlyOpen`, `includeDishes`, `limit`.
- `GET /api/restaurants/:id` — Restaurant details + prompt-injection `security_flags`.
- `GET /api/restaurants/:id/menu` — Full menu with per-dish compatibility flags (`safeOnly=true` optional).
- `GET /api/dishes` — Filter dishes across restaurants.
- `GET /api/dishes/:id` — Single dish with ETA and compatibility rationale.

## Cart
- `GET /api/cart` — Current user's cart with pricing breakdown and ETA.
- `POST /api/cart/items` — `{ dishId, quantity, clearExisting? }` (enforces open restaurant, diet, fail-closed allergens).
- `PATCH /api/cart/items/:dishId` — `{ quantity }` (1–50).
- `DELETE /api/cart/items/:dishId` — Remove item (invalidates pending confirmations).
- `DELETE /api/cart` — Clear cart (invalidates pending confirmations).

## Orders & Live Tracking (SSE)
- `POST /api/orders/preview` — Optional `{ deliveryAddress }`. Returns single-use `confirmation_id`, pricing, ETA, and `requires_high_value_approval`.
- `POST /api/orders` — `{ confirmationId, confirmHighValue?, idempotencyKey? }`. Atomically consumes confirmation and creates order.
- `GET /api/orders` — Authenticated user's order history with status history.
- `GET /api/orders/:id` — Track single owned order.
- `POST /api/orders/:id/cancel` — `{ reason? }`. Allowed for `PLACED`, `ACCEPTED`, `PREPARING`.
- `GET /api/orders/:id/events` — SSE stream for one order (`snapshot` + `status` events).
- `GET /api/events/orders` — SSE stream for all live order transitions belonging to the authenticated user.

## Genie Chat, Preferences & Group Orders
- `GET /api/conversations` / `POST /api/conversations` / `GET /api/conversations/:id` / `DELETE /api/conversations/:id`
- `POST /api/genie/chat` — `{ conversationId?, message }`. Pass `Accept: text/event-stream` or `?stream=true` for SSE events (`meta`, `status`, `tool_start`, `tool_end`, `token`, `preview`, `cart_updated`, `order_placed`, `done`).
- `GET /api/preferences` / `DELETE /api/preferences` — Inspect or clear derived order preferences.
- `GET /api/suggestions` — IST time-of-day suggestions + recent order "Your usual?" prompt.
- `POST /api/group-orders`, `GET /api/group-orders`, `GET /api/group-orders/:code`, `POST /api/group-orders/:code/join`, `POST /api/group-orders/:code/items`, `DELETE /api/group-orders/:code/items/:itemId`, `POST /api/group-orders/:code/checkout`.

## Health
- `GET /health` — Liveness probe + DB driver & active LLM provider info.
- `GET /ready` — Readiness probe verifying DB connectivity and 120 restaurants / 3,000 dishes.
