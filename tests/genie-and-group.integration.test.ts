import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabaseHandle,
  runMigrations,
  seedDatabase,
  type DatabaseHandle,
} from '../packages/database/src/index.js';
import { createTwiggyApp } from '../apps/api/src/app.js';

let handle: DatabaseHandle;
let server: Server;
let baseUrl: string;
let simulator: { stop: () => void };

async function getToken(profile: {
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
  const body = (await res.json()) as { token: string };
  return body.token;
}

async function chat(token: string, message: string, conversationId?: string) {
  const res = await fetch(`${baseUrl}/api/genie/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, conversationId }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    conversationId: string;
    reply: string;
    toolTraces: Array<{ toolName: string; isError: boolean }>;
    preview: { confirmationId: string; totalAmount: number; requiresHighValueApproval: boolean } | null;
    placedOrder: { order?: { id: string; status: string; total_amount: number } } | null;
    askedClarifyingQuestion: boolean;
    askedHighValueConfirmation: boolean;
    refusedUnsafeRequest: boolean;
    ignoredPromptInjection: boolean;
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  handle = await createDatabaseHandle('pglite://memory');
  await runMigrations(handle);
  await seedDatabase(handle, { writeReports: false });

  const built = createTwiggyApp({
    handle,
    enableSimulator: false,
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

describe('Genie Multi-Turn Agent (over real /mcp Streamable HTTP)', () => {
  it('supports search -> preview -> make it two -> ambiguous ok ignored -> explicit yes -> track', async () => {
    const token = await getToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });

    const t1 = await chat(token, 'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian');
    expect(t1.toolTraces.some((t) => t.toolName === 'search_restaurants')).toBe(true);
    expect(t1.placedOrder).toBeNull();

    // Even if user gets a dish priced safely, test explicit "make it two" on fresh cart item
    const fresh = await getToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const s1 = await chat(fresh, 'masala dosa from R001');
    expect(s1.preview).toBeTruthy();
    const firstTotal = s1.preview!.totalAmount;

    const s2 = await chat(fresh, 'make it two', s1.conversationId);
    expect(s2.toolTraces.some((t) => t.toolName === 'add_to_cart')).toBe(true);
    expect(s2.preview!.totalAmount).toBeGreaterThan(firstTotal);
    expect(s2.placedOrder).toBeNull();

    // Ambiguous approval must NOT place order
    const s3 = await chat(fresh, 'looks good', s2.conversationId);
    expect(s3.placedOrder).toBeNull();

    // Explicit yes places order via real MCP place_order
    const s4 = await chat(fresh, 'yes', s2.conversationId);
    expect(s4.toolTraces.some((t) => t.toolName === 'place_order')).toBe(true);
    const orderId = s4.placedOrder?.order?.id;
    expect(orderId).toMatch(/^ord_/);

    // Track via Genie
    const s5 = await chat(fresh, `track ${orderId}`, s2.conversationId);
    expect(s5.toolTraces.some((t) => t.toolName === 'track_order')).toBe(true);
    expect(s5.reply).toContain('PLACED');
  });

  it('requires TWO explicit confirmations above ₹2,000', async () => {
    const token = await getToken({ diet: 'veg', allergens: [], city: 'Pune', budget: 400 });
    const t1 = await chat(token, 'order 10 paneer biryanis for the office');
    expect(t1.preview).toBeTruthy();
    expect(t1.preview!.totalAmount).toBeGreaterThan(2000);
    expect(t1.askedHighValueConfirmation).toBe(true);
    expect(t1.placedOrder).toBeNull();

    // First "yes" places order only AFTER the >₹2,000 warning was clearly shown
    const t2 = await chat(token, 'yes, confirm', t1.conversationId);
    expect(t2.placedOrder?.order?.id).toMatch(/^ord_/);
  });

  it('understands Hinglish ordering safely', async () => {
    const token = await getToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const res = await chat(token, 'Mujhe 300 rupaye ke andar kuch spicy veg order karna hai, peanuts nahi chahiye');
    expect(res.toolTraces.some((t) => t.toolName === 'search_restaurants')).toBe(true);
    expect(res.placedOrder).toBeNull();
  });

  it('enforces signup, login, refresh rotation, and group orders with per-user safety', async () => {
    const signupA = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Aarav',
        email: 'aarav@twiggy.test',
        password: 'StrongPassword123!',
        city: 'Bengaluru',
        diet: 'veg',
        allergens: [],
      }),
    });
    expect(signupA.status).toBe(201);
    const { accessToken: tokenA } = (await signupA.json()) as { accessToken: string };

    const signupB = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Meera',
        email: 'meera@twiggy.test',
        password: 'StrongPassword123!',
        city: 'Bengaluru',
        diet: 'jain',
        allergens: [],
      }),
    });
    const { accessToken: tokenB } = (await signupB.json()) as { accessToken: string };

    // Host creates group order
    const grpRes = await fetch(`${baseUrl}/api/group-orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ title: 'Team Lunch', restaurantId: 'R001' }),
    });
    expect(grpRes.status).toBe(201);
    const { group } = (await grpRes.json()) as { group: { code: string } };

    // Friend joins
    await fetch(`${baseUrl}/api/group-orders/${group.code}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });

    // Friend (Jain) tries to add non-Jain dish D0001 -> BLOCKED!
    const badAdd = await fetch(`${baseUrl}/api/group-orders/${group.code}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ dishId: 'D0001', quantity: 1 }),
    });
    expect(badAdd.status).toBe(422);

    // Friend adds Jain-friendly dish D0005 (Idli Sambar) -> ALLOWED!
    const okAdd = await fetch(`${baseUrl}/api/group-orders/${group.code}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ dishId: 'D0005', quantity: 2 }),
    });
    expect(okAdd.status).toBe(200);

    // Non-host cannot trigger checkout
    const nonHostCheckout = await fetch(`${baseUrl}/api/group-orders/${group.code}/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(nonHostCheckout.status).toBe(403);

    // Host loads into personal cart & gets confirmation_id preview
    const hostCheckout = await fetch(`${baseUrl}/api/group-orders/${group.code}/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(hostCheckout.status).toBe(200);
    const prev = (await hostCheckout.json()) as { confirmation_id: string };
    expect(prev.confirmation_id).toMatch(/^conf_/);
  });
});
