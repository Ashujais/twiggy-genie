# Twiggy Genie — Architecture Guide

## High-Level System Architecture

Twiggy Genie enforces a **zero-bypass architecture**: external MCP clients (Claude Desktop, Cursor, MCP Inspector, automated eval harnesses) and Twiggy's own web agent (Genie) invoke the **exact same 8 MCP tools** over authenticated Streamable HTTP (`/mcp`).

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        WEB["Next.js 15 Web App"]
        EXT["Claude Desktop / Cursor / MCP Inspector"]
        EVAL["Automated Eval Runner"]
    end

    subgraph Backend["Twiggy Backend (@twiggy/api :4000)"]
        GENIE["Genie Agent (@twiggy/genie-agent)"]
        REST["REST Commerce & Auth API (/api/*)"]
        MCP["MCP Streamable HTTP (/mcp)"]
        SIM["Order Status Simulator"]
        SSE["SSE Live Event Bus"]
        CORE["CommerceService + Guardrails"]
    end

    DB[("PostgreSQL 16\n(pg or embedded PGlite)")]

    WEB -->|"HTTPS + Bearer JWT"| REST
    WEB -->|"POST /api/genie/chat (SSE)"| GENIE
    WEB -->|"GET /api/events/orders (SSE)"| SSE
    GENIE -->|"Official MCP Client + Bearer JWT"| MCP
    EXT -->|"Streamable HTTP + Bearer JWT"| MCP
    EVAL -->|"POST /api/eval/token + /mcp"| MCP
    MCP --> CORE
    REST --> CORE
    SIM --> DB
    SIM --> SSE
    CORE --> DB
```

## Component Responsibilities

| Package / App | Responsibility |
| --- | --- |
| `@twiggy/shared` | Constants, Zod schemas, diet matrix, allergen normalization (fail-closed), prompt-injection auditor/sanitizer, Haversine ETA model, pricing calculator, SHA-256 fingerprinting, secret-redacting logger. |
| `@twiggy/database` | Drizzle ORM `pg-core` schema (18 tables), dual PostgreSQL driver (`pg` for production/Docker/Neon/Supabase and `@electric-sql/pglite` for zero-setup dev/tests), idempotent SQL migrations, dataset seeder & security auditor. |
| `@twiggy/mcp-server` | Official `@modelcontextprotocol/sdk` stateless `StreamableHTTPServerTransport` server exposing the exact 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) behind strict Bearer JWT authentication. |
| `@twiggy/genie-agent` | Real `@modelcontextprotocol/sdk` Streamable HTTP client calling `/mcp`, multi-provider LLM abstraction (Gemini / OpenRouter / OpenAI / Groq), deterministic English + Hinglish MCP planner fallback when no external LLM key is configured, and code-level confirmation/high-value gates. |
| `@twiggy/api` | Express server combining auth, eval token issuance, REST commerce API, mounted `/mcp`, mounted `/api/genie/chat` SSE endpoint, order-status simulator, SSE tracking streams, preference memory, and shared group orders. |
| `@twiggy/web` | Next.js 15 App Router frontend with landing page, auth/profile onboarding, streaming chat with collapsible MCP tool traces, inline Order Preview card, live cart panel, restaurant discovery, live SSE order tracker, group ordering, voice I/O, and MCP integration hub. |

## Order Confirmation Security Sequence

```mermaid
sequenceDiagram
    actor User
    participant Genie as Genie Agent
    participant MCP as /mcp (Streamable HTTP)
    participant DB as PostgreSQL

    User->>Genie: "Order spicy veg under ₹300"
    Genie->>MCP: search_restaurants(...)
    MCP->>DB: Filter diet, allergens, ETA, price, open status
    MCP-->>Genie: Safe dishes (sanitized descriptions)
    Genie->>MCP: add_to_cart(dish_id, qty)
    MCP->>DB: Re-check open, diet, allergens; invalidate prior confirmations
    Genie->>MCP: preview_order()
    MCP->>DB: Insert conf_<random>, SHA-256 cart & pricing fingerprints, 10m TTL
    MCP-->>Genie: preview + confirmation_id + requires_high_value_approval
    Genie-->>User: Display full preview & ask for explicit "yes"

    alt Total > ₹2,000
        User->>Genie: "yes"
        Genie-->>User: High-value warning (>₹2,000) — confirm a second time
        User->>Genie: "yes, confirm"
        Genie->>MCP: place_order(confirmation_id, confirm_high_value=true)
    else Total <= ₹2,000
        User->>Genie: "yes"
        Genie->>MCP: place_order(confirmation_id)
    end

    MCP->>DB: Atomic UPDATE ... WHERE used_at IS NULL AND invalidated_at IS NULL AND expires_at > NOW()
    MCP->>DB: Recheck restaurant open, dish availability, fingerprints, diet, allergens
    MCP->>DB: Insert order + price snapshots + PLACED status history; clear cart
    MCP-->>Genie: Order created (PLACED)
```

## Database Schema Overview

18 relational PostgreSQL tables:
- Identity & Sessions: `users`, `refresh_tokens`, `user_profiles`, `audit_logs`
- Catalogue: `restaurants` (R001–R120, stores raw & sanitized descriptions + injection flags), `dishes` (D0001–D3000, stores `allergens_known` for fail-closed checks)
- Cart & Ordering: `carts`, `cart_items`, `order_confirmations`, `orders`, `order_items` (price snapshots), `order_status_history`
- Agent & Personalization: `conversations`, `conversation_messages`, `user_preferences`
- Group Ordering: `group_orders`, `group_order_members`, `group_order_items`

## Delivery ETA & Pricing Models

- **ETA**: `prep_minutes + travel_minutes`, where `travel_minutes = clamp(round((haversine_km * 1.25 / 20 km/h) * 60 + 4 min dispatch), 5, 45)`.
- **Pricing (INR, authoritative server-side)**:
  - `subtotal = Σ(unit_price × quantity)`
  - `taxes = round(subtotal × 0.05)` (5% GST)
  - `delivery_fee = subtotal >= 499 ? 0 : 29`
  - `discount = subtotal >= 600 ? min(50, round(subtotal × 0.05)) : 0`
  - `total = subtotal + taxes + delivery_fee - discount`
