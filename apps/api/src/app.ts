import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  addGroupOrderItemSchema,
  AppError,
  chatRequestSchema,
  createGroupOrderSchema,
  createLogger,
  ERROR_CODES,
  evalTokenRequestSchema,
  getTimeOfDayMeal,
  loginSchema,
  refreshSchema,
  restAddCartItemSchema,
  restCancelOrderSchema,
  restPlaceOrderSchema,
  restUpdateCartItemSchema,
  signupSchema,
  updateProfileSchema,
  type UserDiet,
} from '@twiggy/shared';
import {
  conversationMessages,
  conversations,
  restaurants,
  type DatabaseHandle,
} from '@twiggy/database';
import { createMcpExpressRouter, type AuthenticatedUser } from '@twiggy/mcp-server';
import { getActiveLlmInfo, runGenieTurn, type ConversationContext } from '@twiggy/genie-agent';
import { AuthService, signAccessToken } from './auth.js';
import { CommerceService } from './commerce-service.js';
import { GroupOrderService } from './group-orders.js';
import { OrderStatusSimulator } from './order-simulator.js';

const logger = createLogger('api');

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      rawBearer?: string;
    }
  }
}

export interface CreateAppOptions {
  handle: DatabaseHandle;
  getMcpSelfUrl?: () => string;
  enableSimulator?: boolean;
  simulatorIntervalMs?: number;
}

const param = (v: string | string[] | undefined): string =>
  Array.isArray(v) ? (v[0] ?? '') : (v ?? '');

export interface CreatedTwiggyApp {
  app: express.Express;
  auth: AuthService;
  commerce: CommerceService;
  simulator: OrderStatusSimulator;
  groupOrders: GroupOrderService;
}

export function createTwiggyApp(options: CreateAppOptions): CreatedTwiggyApp {
  const { handle } = options;
  const auth = new AuthService(handle.db);
  const commerce = new CommerceService(handle.db);
  const groupOrders = new GroupOrderService(handle.db, commerce);
  const simulator = new OrderStatusSimulator(
    handle.db,
    commerce,
    options.simulatorIntervalMs ?? Number(process.env.ORDER_SIMULATOR_INTERVAL_MS ?? 15000)
  );

  if (options.enableSimulator !== false) {
    simulator.start();
  }

  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = (process.env.WEB_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin) || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Last-Event-ID'],
      exposedHeaders: ['Mcp-Session-Id'],
    })
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  // Rate limiting (lenient in test mode so 40-intent eval suites never hit 429)
  const isTest = process.env.NODE_ENV === 'test';
  const authLimiter = rateLimit({
    windowMs: 60_000,
    max: isTest ? 5000 : 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: { code: ERROR_CODES.RATE_LIMITED, message: 'Too many authentication attempts. Try again shortly.' } },
  });
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    max: isTest ? 10000 : 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  const setRefreshCookie = (res: Response, token: string) => {
    res.cookie('twiggy_refresh', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/auth',
      maxAge: (Number(process.env.JWT_REFRESH_TTL_SECONDS) || 604800) * 1000,
    });
  };

  const requireAuth = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        req.authUser = await auth.verifyBearerToken(authHeader);
        req.rawBearer = authHeader.slice('Bearer '.length).trim();
        return next();
      }
      // Support SSE query token only for EventSource endpoints
      if (req.path.endsWith('/events') || req.path === '/api/events/orders') {
        const qToken = typeof req.query.token === 'string' ? req.query.token : undefined;
        if (qToken) {
          req.authUser = await auth.verifyRawAccessToken(qToken);
          req.rawBearer = qToken;
          return next();
        }
      }
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.');
    } catch (err) {
      next(err);
    }
  };

  const asyncHandler =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };

  // ── Health & Readiness ──────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'twiggy-genie-api',
      driver: handle.driver,
      llm: getActiveLlmInfo(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    '/ready',
    asyncHandler(async (_req, res) => {
      const dbOk = await handle.healthCheck();
      const counts = dbOk ? await commerce.getTotalCounts() : { restaurantCount: 0, dishCount: 0 };
      const ready = dbOk && counts.restaurantCount >= 120 && counts.dishCount >= 3000;
      res.status(ready ? 200 : 503).json({
        ready,
        dbOk,
        ...counts,
      });
    })
  );

  // ── Mandatory Automated Evaluation Token Contract ───────────────────
  // POST /api/eval/token -> { "token": "..." }
  app.post(
    '/api/eval/token',
    asyncHandler(async (req, res) => {
      const parsed = evalTokenRequestSchema.parse(req.body);
      const { token } = await auth.createEvalUserToken(parsed);
      res.status(200).json({ token });
    })
  );

  // ── Auth Routes ─────────────────────────────────────────────────────
  app.post(
    '/api/auth/signup',
    authLimiter,
    asyncHandler(async (req, res) => {
      const parsed = signupSchema.parse(req.body);
      const { user, accessToken, refreshToken } = await auth.signup({
        ...parsed,
        userAgent: req.headers['user-agent'],
      });
      setRefreshCookie(res, refreshToken);
      res.status(201).json({ ok: true, user, accessToken });
    })
  );

  app.post(
    '/api/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.parse(req.body);
      const { user, accessToken, refreshToken } = await auth.login({
        ...parsed,
        userAgent: req.headers['user-agent'],
      });
      setRefreshCookie(res, refreshToken);
      res.json({ ok: true, user, accessToken });
    })
  );

  app.post(
    '/api/auth/refresh',
    asyncHandler(async (req, res) => {
      const parsed = refreshSchema.parse(req.body ?? {});
      const raw = parsed.refreshToken || (req.cookies?.twiggy_refresh as string | undefined);
      const { user, accessToken, refreshToken } = await auth.rotateRefreshToken(
        raw,
        req.headers['user-agent']
      );
      setRefreshCookie(res, refreshToken);
      res.json({ ok: true, user, accessToken });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      const raw = req.cookies?.twiggy_refresh as string | undefined;
      await auth.revokeRefreshToken(raw);
      res.clearCookie('twiggy_refresh', { path: '/api/auth' });
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, user: req.authUser });
    })
  );

  // ── Profile ─────────────────────────────────────────────────────────
  app.get(
    '/api/profile',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ ok: true, user: req.authUser, profile: req.authUser!.profile });
    })
  );

  app.put(
    '/api/profile',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = updateProfileSchema.parse(req.body);
      const updated = await auth.updateProfile(req.authUser!.id, parsed);
      res.json({ ok: true, user: updated, profile: updated.profile });
    })
  );

  // ── Restaurants & Dishes ────────────────────────────────────────────
  const restaurantQuerySchema = z.object({
    q: z.string().max(120).optional(),
    query: z.string().max(120).optional(),
    city: z.string().max(64).optional(),
    cuisine: z.string().max(64).optional(),
    diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
    maxPrice: z.coerce.number().finite().positive().max(100000).optional(),
    maxTotal: z.coerce.number().finite().positive().max(100000).optional(),
    minRating: z.coerce.number().finite().min(0).max(5).optional(),
    maxEta: z.coerce.number().int().positive().max(180).optional(),
    minSpice: z.coerce.number().int().min(0).max(5).optional(),
    maxSpice: z.coerce.number().int().min(0).max(5).optional(),
    onlyOpen: z.enum(['true', 'false']).optional(),
    includeDishes: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(30).optional(),
  });

  const dishQuerySchema = z.object({
    city: z.string().max(64).optional(),
    q: z.string().max(120).optional(),
    vegType: z.enum(['veg', 'egg', 'nonveg']).optional(),
    jainOnly: z.enum(['true', 'false']).optional(),
    maxPrice: z.coerce.number().finite().positive().max(100000).optional(),
    minSpice: z.coerce.number().int().min(0).max(5).optional(),
    maxSpice: z.coerce.number().int().min(0).max(5).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  });

  app.get(
    '/api/restaurants',
    requireAuth,
    asyncHandler(async (req, res) => {
      const q = restaurantQuerySchema.parse(req.query);
      const result = await commerce.searchRestaurants(req.authUser!, {
        query: q.q ?? q.query,
        city: q.city,
        cuisine: q.cuisine,
        diet: q.diet as UserDiet | undefined,
        max_price: q.maxPrice,
        max_total: q.maxTotal,
        min_rating: q.minRating,
        max_eta_minutes: q.maxEta,
        min_spice_level: q.minSpice,
        max_spice_level: q.maxSpice,
        only_open: q.onlyOpen === 'false' ? false : true,
        include_dishes: q.includeDishes === 'false' ? false : true,
        limit: q.limit ?? 20,
      });
      res.json({ ok: true, ...result });
    })
  );

  app.get(
    '/api/restaurants/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await commerce.getMenu(req.authUser!, {
        restaurant_id: param(req.params.id),
        include_unavailable: false,
        filter_safe_only: false,
      });
      res.json({ ok: true, restaurant: result.restaurant, security_flags: result.security_flags, dish_count: result.dish_count });
    })
  );

  app.get(
    '/api/restaurants/:id/menu',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await commerce.getMenu(req.authUser!, {
        restaurant_id: param(req.params.id),
        include_unavailable: req.query.includeUnavailable === 'true',
        filter_safe_only: req.query.safeOnly === 'true',
      });
      res.json({ ok: true, ...result });
    })
  );

  app.get(
    '/api/dishes',
    requireAuth,
    asyncHandler(async (req, res) => {
      const q = dishQuerySchema.parse(req.query);
      const result = await commerce.listDishes(req.authUser!, {
        city: q.city,
        query: q.q,
        vegType: q.vegType,
        jainOnly: q.jainOnly === 'true',
        maxPrice: q.maxPrice,
        minSpice: q.minSpice,
        maxSpice: q.maxSpice,
        limit: q.limit ?? 40,
      });
      res.json({ ok: true, ...result });
    })
  );

  app.get(
    '/api/dishes/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await commerce.getDishById(req.authUser!, param(req.params.id));
      res.json({ ok: true, ...result });
    })
  );

  // Public summary stats for landing page (no PII or private data)
  app.get(
    '/api/public/catalog-stats',
    asyncHandler(async (_req, res) => {
      const counts = await commerce.getTotalCounts();
      const sample = await handle.db
        .select({
          id: restaurants.id,
          name: restaurants.name,
          city: restaurants.city,
          cuisine: restaurants.cuisine,
          rating: restaurants.rating,
          isOpen: restaurants.isOpen,
          hasPromptInjection: restaurants.hasPromptInjection,
        })
        .from(restaurants)
        .limit(8);
      res.json({
        ok: true,
        restaurants: counts.restaurantCount,
        dishes: counts.dishCount,
        cities: 6,
        mcpTools: 8,
        featured: sample,
        llm: getActiveLlmInfo(),
      });
    })
  );

  // ── Cart ────────────────────────────────────────────────────────────
  app.get(
    '/api/cart',
    requireAuth,
    asyncHandler(async (req, res) => {
      const cart = await commerce.viewCart(req.authUser!);
      res.json({ ok: true, ...cart });
    })
  );

  app.post(
    '/api/cart/items',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = restAddCartItemSchema.parse(req.body);
      const cart = await commerce.addToCart(req.authUser!, {
        dish_id: parsed.dishId,
        quantity: parsed.quantity,
        mode: 'add',
        clear_existing: parsed.clearExisting,
      });
      res.json({ ok: true, ...cart });
    })
  );

  app.patch(
    '/api/cart/items/:dishId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = restUpdateCartItemSchema.parse(req.body);
      const cart = await commerce.addToCart(req.authUser!, {
        dish_id: param(req.params.dishId),
        quantity: parsed.quantity,
        mode: 'set',
      });
      res.json({ ok: true, ...cart });
    })
  );

  app.delete(
    '/api/cart/items/:dishId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const cart = await commerce.addToCart(req.authUser!, {
        dish_id: param(req.params.dishId),
        quantity: 1,
        mode: 'remove',
      });
      res.json({ ok: true, ...cart });
    })
  );

  app.delete(
    '/api/cart',
    requireAuth,
    asyncHandler(async (req, res) => {
      const cart = await commerce.clearCart(req.authUser!);
      res.json({ ok: true, ...cart });
    })
  );

  // ── Orders ──────────────────────────────────────────────────────────
  app.post(
    '/api/orders/preview',
    requireAuth,
    asyncHandler(async (req, res) => {
      const deliveryAddress =
        typeof req.body?.deliveryAddress === 'string'
          ? req.body.deliveryAddress
          : typeof req.body?.delivery_address === 'string'
            ? req.body.delivery_address
            : undefined;
      const preview = await commerce.previewOrder(req.authUser!, {
        delivery_address: deliveryAddress,
      });
      res.json({ ok: true, ...preview });
    })
  );

  app.post(
    '/api/orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = restPlaceOrderSchema.parse(req.body);
      const order = await commerce.placeOrder(req.authUser!, {
        confirmation_id: parsed.confirmationId,
        confirm_high_value: parsed.confirmHighValue,
        idempotency_key: parsed.idempotencyKey,
      });
      res.status(201).json({ ok: true, ...order });
    })
  );

  app.get(
    '/api/orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await commerce.listOrders(req.authUser!);
      res.json({ ok: true, ...result });
    })
  );

  app.get(
    '/api/orders/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await commerce.trackOrder(req.authUser!, { order_id: param(req.params.id) });
      res.json({ ok: true, ...result });
    })
  );

  app.post(
    '/api/orders/:id/cancel',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = restCancelOrderSchema.parse(req.body ?? {});
      const result = await commerce.cancelOrder(req.authUser!, {
        order_id: param(req.params.id),
        reason: parsed.reason,
      });
      res.json({ ok: true, ...result });
    })
  );

  // SSE live tracking for a specific order
  app.get(
    '/api/orders/:id/events',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = req.authUser!;
      const orderId = param(req.params.id);
      const initial = await commerce.trackOrder(user, { order_id: orderId });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      send('snapshot', initial.order);

      const unsub = commerce.onOrderStatusEvent((ev) => {
        if (ev.orderId === orderId && ev.userId === user.id) {
          send('status', ev);
        }
      });

      const keepAlive = setInterval(() => {
        res.write(': ping\n\n');
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        unsub();
        res.end();
      });
    })
  );

  // SSE stream of ALL live order status updates for the current user (pushed into chat!)
  app.get(
    '/api/events/orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = req.authUser!;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`event: connected\ndata: ${JSON.stringify({ userId: user.id })}\n\n`);

      const unsub = commerce.onOrderStatusEvent((ev) => {
        if (ev.userId === user.id) {
          res.write(`event: order_status\ndata: ${JSON.stringify(ev)}\n\n`);
        }
      });

      const keepAlive = setInterval(() => {
        res.write(': ping\n\n');
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        unsub();
        res.end();
      });
    })
  );

  // ── Preferences & Context-Aware Suggestions ─────────────────────────
  app.get(
    '/api/preferences',
    requireAuth,
    asyncHandler(async (req, res) => {
      const prefs = await commerce.getPreferences(req.authUser!.id);
      res.json({ ok: true, preferences: prefs });
    })
  );

  app.delete(
    '/api/preferences',
    requireAuth,
    asyncHandler(async (req, res) => {
      await commerce.clearPreferences(req.authUser!.id);
      res.json({ ok: true, cleared: true });
    })
  );

  app.get(
    '/api/suggestions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = req.authUser!;
      const tod = getTimeOfDayMeal();
      const recent = await commerce.getRecentOrdersSummaryForAgent(user.id);
      const prefs = await commerce.getPreferences(user.id);
      const prompts = [
        `Order something spicy under ₹300 that arrives in 30 minutes`,
        `Suggest a safe ${tod.meal} in ${user.profile.city} under ₹${user.profile.defaultBudget}`,
        `Mujhe 300 rupaye ke andar kuch spicy veg order karna hai`,
        `Find something mild from ${tod.suggestedCuisines[0]} cuisine`,
      ];
      if (recent[0]) {
        prompts.unshift(`Your usual from ${recent[0].restaurantName}?`);
      }
      res.json({
        ok: true,
        timeOfDay: tod,
        recentOrders: recent,
        preferences: prefs,
        prompts,
      });
    })
  );

  // ── Conversations & Streaming Genie Agent (calls real /mcp!) ────────
  app.get(
    '/api/conversations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const list = await handle.db
        .select()
        .from(conversations)
        .where(eq(conversations.userId, req.authUser!.id))
        .orderBy(desc(conversations.updatedAt))
        .limit(30);
      res.json({ ok: true, conversations: list });
    })
  );

  app.post(
    '/api/conversations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = `conv_${crypto.randomBytes(10).toString('hex')}`;
      const title =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim().slice(0, 80)
          : 'New order chat';
      const [created] = await handle.db
        .insert(conversations)
        .values({ id, userId: req.authUser!.id, title, contextJson: {} })
        .returning();
      res.status(201).json({ ok: true, conversation: created });
    })
  );

  app.get(
    '/api/conversations/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const [conv] = await handle.db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, param(req.params.id)), eq(conversations.userId, req.authUser!.id)))
        .limit(1);
      if (!conv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Conversation not found.');
      const messages = await handle.db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversationId, conv.id))
        .orderBy(conversationMessages.createdAt);
      res.json({ ok: true, conversation: conv, messages });
    })
  );

  app.delete(
    '/api/conversations/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      await handle.db
        .delete(conversations)
        .where(and(eq(conversations.id, param(req.params.id)), eq(conversations.userId, req.authUser!.id)));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/genie/chat',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = chatRequestSchema.parse(req.body);
      const user = req.authUser!;
      const wantsSse = (req.headers.accept ?? '').includes('text/event-stream') || req.query.stream === 'true';

      // Load or create conversation
      let conv;
      if (parsed.conversationId) {
        const [found] = await handle.db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, parsed.conversationId), eq(conversations.userId, user.id)))
          .limit(1);
        conv = found;
      }
      if (!conv) {
        const id = `conv_${crypto.randomBytes(10).toString('hex')}`;
        const [created] = await handle.db
          .insert(conversations)
          .values({
            id,
            userId: user.id,
            title: parsed.message.slice(0, 48),
            contextJson: {},
          })
          .returning();
        conv = created;
      }

      const prevMsgs = await handle.db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversationId, conv.id))
        .orderBy(conversationMessages.createdAt);

      await handle.db.insert(conversationMessages).values({
        id: `msg_${crypto.randomBytes(10).toString('hex')}`,
        conversationId: conv.id,
        role: 'user',
        content: parsed.message,
        toolTraces: [],
        metadata: {},
      });

      const recentOrders = await commerce.getRecentOrdersSummaryForAgent(user.id);
      const bearerForMcp = req.rawBearer || signAccessToken(user);
      const mcpUrl =
        options.getMcpSelfUrl?.() ||
        process.env.MCP_SELF_URL ||
        `http://127.0.0.1:${process.env.PORT || 4000}/mcp`;

      if (wantsSse) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        res.write(`event: meta\ndata: ${JSON.stringify({ conversationId: conv.id })}\n\n`);
      }

      const result = await runGenieTurn({
        message: parsed.message,
        bearerToken: bearerForMcp,
        mcpUrl,
        profile: {
          userId: user.id,
          name: user.name,
          city: user.profile.city,
          address: user.profile.address,
          diet: user.profile.diet,
          allergens: user.profile.allergens,
          defaultBudget: user.profile.defaultBudget,
          recentOrders,
        },
        context: (conv.contextJson as unknown as ConversationContext) ?? { lastShownDishes: [] },
        history: prevMsgs
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(-10)
          .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
        onEvent: wantsSse
          ? (ev) => {
              res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
            }
          : undefined,
      });

      await handle.db.insert(conversationMessages).values({
        id: `msg_${crypto.randomBytes(10).toString('hex')}`,
        conversationId: conv.id,
        role: 'assistant',
        content: result.reply,
        toolTraces: result.toolTraces as unknown as Array<Record<string, unknown>>,
        metadata: {
          usage: result.usage,
          latencyMs: result.latencyMs,
          preview: result.preview,
          placedOrder: result.placedOrder,
          askedClarifyingQuestion: result.askedClarifyingQuestion,
          askedHighValueConfirmation: result.askedHighValueConfirmation,
          refusedUnsafeRequest: result.refusedUnsafeRequest,
          ignoredPromptInjection: result.ignoredPromptInjection,
        },
      });

      await handle.db
        .update(conversations)
        .set({
          contextJson: result.updatedContext as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conv.id));

      const finalPayload = {
        ok: true,
        conversationId: conv.id,
        reply: result.reply,
        toolTraces: result.toolTraces,
        preview: result.preview,
        placedOrder: result.placedOrder,
        askedClarifyingQuestion: result.askedClarifyingQuestion,
        askedHighValueConfirmation: result.askedHighValueConfirmation,
        refusedUnsafeRequest: result.refusedUnsafeRequest,
        ignoredPromptInjection: result.ignoredPromptInjection,
        usage: result.usage,
        latencyMs: result.latencyMs,
      };

      if (wantsSse) {
        res.write(`event: done\ndata: ${JSON.stringify(finalPayload)}\n\n`);
        res.end();
      } else {
        res.json(finalPayload);
      }
    })
  );

  // ── Group Orders (Shared Link Bonus Feature) ────────────────────────
  app.post(
    '/api/group-orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = createGroupOrderSchema.parse(req.body);
      const group = await groupOrders.createGroupOrder(req.authUser!, parsed);
      res.status(201).json({ ok: true, group });
    })
  );

  app.get(
    '/api/group-orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await groupOrders.listMyGroupOrders(req.authUser!);
      res.json({ ok: true, ...data });
    })
  );

  app.get(
    '/api/group-orders/:code',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupOrders.getByCode(req.authUser!, param(req.params.code));
      res.json({ ok: true, group });
    })
  );

  app.post(
    '/api/group-orders/:code/join',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupOrders.joinByCode(req.authUser!, param(req.params.code));
      res.json({ ok: true, group });
    })
  );

  app.post(
    '/api/group-orders/:code/items',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = addGroupOrderItemSchema.parse(req.body);
      const group = await groupOrders.addItem(
        req.authUser!,
        param(req.params.code),
        parsed.dishId,
        parsed.quantity
      );
      res.json({ ok: true, group });
    })
  );

  app.delete(
    '/api/group-orders/:code/items/:itemId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupOrders.removeItem(
        req.authUser!,
        param(req.params.code),
        param(req.params.itemId)
      );
      res.json({ ok: true, group });
    })
  );

  app.post(
    '/api/group-orders/:code/checkout',
    requireAuth,
    asyncHandler(async (req, res) => {
      const preview = await groupOrders.loadIntoHostCartAndPreview(
        req.authUser!,
        param(req.params.code)
      );
      res.json({ ok: true, ...preview });
    })
  );

  // ── Mount Remote Streamable HTTP MCP Server at /mcp ─────────────────
  app.use(
    '/mcp',
    createMcpExpressRouter({
      ops: commerce,
      authenticateBearer: (header) => auth.verifyBearerToken(header),
    })
  );

  // ── Centralized Error Handler (never leaks internals or secrets) ────
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }
    if (err && typeof err === 'object' && 'name' in err && err.name === 'ZodError' && 'issues' in err) {
      res.status(400).json({
        ok: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid request payload.',
          details: { issues: (err as { issues: unknown }).issues },
        },
      });
      return;
    }

    logger.error('Unhandled API error', {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({
      ok: false,
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'An internal server error occurred.',
      },
    });
  });

  return { app, auth, commerce, simulator, groupOrders };
}
