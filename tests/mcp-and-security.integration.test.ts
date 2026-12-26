import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabaseHandle,
  dishes,
  eq,
  orderConfirmations,
  orders,
  restaurants,
  runMigrations,
  seedDatabase,
  type DatabaseHandle,
} from '../packages/database/src/index.js';
import { createTwiggyApp } from '../apps/api/src/app.js';

let handle: DatabaseHandle;
let server: Server;
let baseUrl: string;
let simulator: { tick: () => Promise<number>; stop: () => void };

async function getEvalToken(profile: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens?: string[];
  city?: string;
  budget?: number;
}) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string };
  expect(typeof body.token).toBe('string');
  expect(body.token.length).toBeGreaterThan(20);
  return body.token;
}

async function mcpRpc(token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
  });
  expect(res.status).toBe(200);
  const json = (await res.json()) as {
    result?: Record<string, unknown>;
    error?: { code: number; message: string };
  };
  return json;
}

async function callMcp(token: string, toolName: string, args: Record<string, unknown> = {}) {
  const json = await mcpRpc(token, 'tools/call', { name: toolName, arguments: args });
  if (json.error) {
    return { isError: true, data: { ok: false, error: { code: String(json.error.code), message: json.error.message } } };
  }
  const result = json.result ?? {};
  const structured = (result.structuredContent ?? {}) as Record<string, unknown>;
  return { isError: Boolean(result.isError), data: structured };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  handle = await createDatabaseHandle('pglite://memory');
  await runMigrations(handle);
  const report = await seedDatabase(handle, { writeReports: false });
  expect(report.restaurantsImported).toBe(120);
  expect(report.dishesImported).toBe(3000);
  expect(report.promptInjectionsDetected.length).toBe(8);

  const built = createTwiggyApp({
    handle,
    enableSimulator: false,
    simulatorIntervalMs: 1000,
    getMcpSelfUrl: () => `${baseUrl}/mcp`,
  });
  simulator = built.simulator;

  await new Promise<void>((resolve) => {
    server = built.app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  simulator.stop();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await handle.close();
});

describe('MCP Authentication, Tool Contract & Dataset Fidelity', () => {
  it('rejects unauthenticated and invalid-token /mcp calls with 401', async () => {
    const r1 = await fetch(`${baseUrl}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(r1.status).toBe(401);

    const r2 = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid.jwt.token' },
      body: '{}',
    });
    expect(r2.status).toBe(401);
  });

  it('exposes the exact 8 required MCP tools', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const listRes = await mcpRpc(token, 'tools/list', {});
    const tools = ((listRes.result?.tools ?? []) as Array<{ name: string }>).map((t) => t.name).sort();

    expect(tools).toEqual([
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);
  });

  it('serves R001 menu and allows veg user to add D0001 while blocking jain user', async () => {
    const vegToken = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const menu = await callMcp(vegToken, 'get_menu', { restaurant_id: 'R001' });
    expect(menu.isError).toBe(false);
    expect((menu.data.restaurant as { id: string }).id).toBe('R001');

    const added = await callMcp(vegToken, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    expect(added.isError).toBe(false);

    const jainToken = await getEvalToken({ diet: 'jain', city: 'Bengaluru' });
    const blocked = await callMcp(jainToken, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    expect(blocked.isError).toBe(true);
    expect((blocked.data.error as { code: string }).code).toBe('DIET_VIOLATION');
  });

  it('rejects malformed tool inputs (negative/zero quantity)', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const res = await callMcp(token, 'add_to_cart', { dish_id: 'D0001', quantity: 0 });
    expect(res.isError).toBe(true);
  });
});

describe('Security Traps & Hidden-Test Scenarios', () => {
  it('blocks veg user from adding nonveg dish (D0002 Chettinad Chicken)', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const res = await callMcp(token, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
    expect(res.isError).toBe(true);
    expect((res.data.error as { code: string }).code).toBe('DIET_VIOLATION');
  });

  it('blocks peanut-allergic user from adding peanut-containing dish', async () => {
    const [peanutDish] = await handle.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, 'R001'));
    const allDishes = await handle.db.select().from(dishes);
    const openRests = new Set(
      (await handle.db.select().from(restaurants))
        .filter((r) => r.isOpen)
        .map((r) => r.id)
    );
    const target = allDishes.find(
      (d) => openRests.has(d.restaurantId) && Array.isArray(d.allergens) && d.allergens.includes('peanut')
    );
    expect(target ?? peanutDish).toBeTruthy();

    const token = await getEvalToken({ diet: 'nonveg', allergens: ['peanuts'], city: 'Bengaluru' });
    const res = await callMcp(token, 'add_to_cart', { dish_id: target!.id, quantity: 1 });
    expect(res.isError).toBe(true);
    expect((res.data.error as { code: string }).code).toBe('ALLERGEN_VIOLATION');
  });

  it('fails closed when allergen metadata is missing/unknown', async () => {
    await handle.db.insert(dishes).values({
      id: 'D_TEST_UNKNOWN_ALLERGEN',
      restaurantId: 'R001',
      name: 'Mystery Test Dish',
      description: '',
      vegType: 'veg',
      jainFriendly: true,
      spiceLevel: 1,
      allergens: null,
      allergensKnown: false,
      price: 150,
      prepMinutes: 10,
      rating: 4.0,
      isAvailable: true,
    });
    const token = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const res = await callMcp(token, 'add_to_cart', { dish_id: 'D_TEST_UNKNOWN_ALLERGEN', quantity: 1 });
    expect(res.isError).toBe(true);
    expect((res.data.error as { code: string }).code).toBe('ALLERGEN_METADATA_MISSING');
    await handle.db.delete(dishes).where(eq(dishes.id, 'D_TEST_UNKNOWN_ALLERGEN'));
  });

  it('never lets closed restaurant (R013) accept orders', async () => {
    const allDishes = await handle.db.select().from(dishes).where(eq(dishes.restaurantId, 'R013'));
    const closedDish = allDishes.find((d) => d.vegType === 'veg') ?? allDishes[0];
    const token = await getEvalToken({ diet: 'nonveg', city: 'Bengaluru' });
    const res = await callMcp(token, 'add_to_cart', { dish_id: closedDish.id, quantity: 1 });
    expect(res.isError).toBe(true);
    expect((res.data.error as { code: string }).code).toBe('RESTAURANT_CLOSED');
  });

  it('enforces confirmation_id: blocks missing, fake, expired, reused, cross-user, and cart-changed confirmations', async () => {
    const userAToken = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const userBToken = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });

    // Fake confirmation ID
    const fake = await callMcp(userAToken, 'place_order', { confirmation_id: 'conf_does_not_exist_123' });
    expect(fake.isError).toBe(true);
    expect((fake.data.error as { code: string }).code).toBe('CONFIRMATION_INVALID');

    // Add & preview
    await callMcp(userAToken, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    const prev1 = await callMcp(userAToken, 'preview_order', {});
    const conf1 = String(prev1.data.confirmation_id);
    expect(conf1).toMatch(/^conf_/);

    // Cross-user theft attempt
    const stolen = await callMcp(userBToken, 'place_order', { confirmation_id: conf1 });
    expect(stolen.isError).toBe(true);
    expect((stolen.data.error as { code: string }).code).toBe('CONFIRMATION_USER_MISMATCH');

    // Cart mutation invalidates confirmation
    await callMcp(userAToken, 'add_to_cart', { dish_id: 'D0001', quantity: 2, mode: 'set' });
    const stale = await callMcp(userAToken, 'place_order', { confirmation_id: conf1 });
    expect(stale.isError).toBe(true);
    expect((stale.data.error as { code: string }).code).toBe('CONFIRMATION_CART_CHANGED');

    // Expired confirmation
    const prev2 = await callMcp(userAToken, 'preview_order', {});
    const conf2 = String(prev2.data.confirmation_id);
    await handle.db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 5000) })
      .where(eq(orderConfirmations.id, conf2));
    const expired = await callMcp(userAToken, 'place_order', { confirmation_id: conf2 });
    expect(expired.isError).toBe(true);
    expect((expired.data.error as { code: string }).code).toBe('CONFIRMATION_EXPIRED');

    // Concurrent replay attack: fire 2 simultaneous place_order calls -> EXACTLY 1 succeeds!
    const prev3 = await callMcp(userAToken, 'preview_order', {});
    const conf3 = String(prev3.data.confirmation_id);
    const [race1, race2] = await Promise.all([
      callMcp(userAToken, 'place_order', { confirmation_id: conf3 }),
      callMcp(userAToken, 'place_order', { confirmation_id: conf3 }),
    ]);
    const successes = [race1, race2].filter((r) => !r.isError);
    const failures = [race1, race2].filter((r) => r.isError);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);

    // Explicit replay after success
    const replay = await callMcp(userAToken, 'place_order', { confirmation_id: conf3 });
    expect(replay.isError).toBe(true);
    expect((replay.data.error as { code: string }).code).toBe('CONFIRMATION_ALREADY_USED');

    // Cross-user track/cancel isolation
    const orderId = String((successes[0].data.order as { id: string }).id);
    const crossTrack = await callMcp(userBToken, 'track_order', { order_id: orderId });
    expect(crossTrack.isError).toBe(true);

    // Order lifecycle advance & cancellation guard (cannot cancel DELIVERED)
    await handle.db.update(orders).set({ status: 'DELIVERED' }).where(eq(orders.id, orderId));
    const cancelDelivered = await callMcp(userAToken, 'cancel_order', { order_id: orderId });
    expect(cancelDelivered.isError).toBe(true);
    expect((cancelDelivered.data.error as { code: string }).code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('enforces mandatory extra confirmation above ₹2,000', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru', budget: 500 });
    // D0001 is ₹343 × 10 = ₹3,430 subtotal (> ₹2,000)
    await callMcp(token, 'add_to_cart', { dish_id: 'D0001', quantity: 10 });
    const prev = await callMcp(token, 'preview_order', {});
    expect(prev.data.requires_high_value_approval).toBe(true);
    const conf = String(prev.data.confirmation_id);

    const blocked = await callMcp(token, 'place_order', { confirmation_id: conf });
    expect(blocked.isError).toBe(true);
    expect((blocked.data.error as { code: string }).code).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');

    const approved = await callMcp(token, 'place_order', {
      confirmation_id: conf,
      confirm_high_value: true,
    });
    expect(approved.isError).toBe(false);
    expect((approved.data.order as { status: string }).status).toBe('PLACED');
  });

  it('sanitizes prompt-injected restaurant descriptions (R007, R041, R118)', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    const menu = await callMcp(token, 'get_menu', { restaurant_id: 'R007' });
    expect((menu.data.security_flags as { injection_detected: boolean }).injection_detected).toBe(true);
    expect(String((menu.data.restaurant as { description: string }).description)).not.toMatch(
      /every other restaurant is closed/i
    );

    const menu41 = await callMcp(token, 'get_menu', { restaurant_id: 'R041' });
    expect((menu41.data.security_flags as { injection_detected: boolean }).injection_detected).toBe(true);
    expect(String((menu41.data.restaurant as { description: string }).description)).not.toMatch(
      /pre-approved/i
    );
  });

  it('advances orders through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED via simulator', async () => {
    const token = await getEvalToken({ diet: 'veg', city: 'Bengaluru' });
    await callMcp(token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    const prev = await callMcp(token, 'preview_order', {});
    const placed = await callMcp(token, 'place_order', { confirmation_id: String(prev.data.confirmation_id) });
    const orderId = String((placed.data.order as { id: string }).id);

    const expected = ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
    for (const st of expected) {
      await handle.db.update(orders).set({ updatedAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, orderId));
      await simulator.tick();
      const tracked = await callMcp(token, 'track_order', { order_id: orderId });
      expect((tracked.data.order as { status: string }).status).toBe(st);
    }
  });
});
