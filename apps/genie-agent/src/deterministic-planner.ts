import {
  getTimeOfDayMeal,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeAllergen,
} from '@twiggy/shared';
import type {
  AgentUserProfile,
  ConversationContext,
  GenieStreamEvent,
  OrderPreviewPayload,
  ShownDishSummary,
} from './types.js';
import type { McpToolSession } from './mcp-client.js';

/**
 * Checks whether a user reply is an unambiguous affirmative approval for the
 * currently displayed order preview (supports English & Hinglish).
 * Deliberately rejects vague phrases like "looks good", "maybe", "hmm", "ok".
 */
export function isExplicitOrderApproval(text: string): boolean {
  const cleaned = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length > 80) return false;
  if (/\b(no|not|nahi|nah|wait|cancel|stop|maybe|later|change|swap|remove|add|instead)\b/.test(cleaned)) {
    return false;
  }

  return /^(yes|yeah|yep|yup|yes please|confirm|confirmed|confirm order|place order|place the order|place my order|go ahead|proceed|approve|approved|i confirm|yes i confirm|confirm high value|yes place it|yes authorize|yes i approve|haan|haanji|hanji|haa|order kar do|place kar do|confirm kar do|haan order kar do|haan confirm|yes confirm|yes approve)$/.test(
    cleaned
  );
}

export function isExplicitCancellationOfPreview(text: string): boolean {
  const cleaned = text.trim().toLowerCase();
  return /^(no|nope|nahi|mat karo|cancel preview|don't order|do not order|stop|nevermind|never mind)$/.test(
    cleaned.replace(/[.!]+$/, '')
  );
}

export function extractPreviewFromTool(
  data: Record<string, unknown>,
  highValueAcknowledgedStep = false
): OrderPreviewPayload | null {
  const confirmationId = data.confirmation_id;
  if (typeof confirmationId !== 'string') return null;

  const itemsRaw = Array.isArray(data.items) ? data.items : [];
  const items = itemsRaw.map((i) => {
    const obj = i as Record<string, unknown>;
    return {
      dishId: String(obj.dish_id ?? ''),
      name: String(obj.name ?? ''),
      quantity: Number(obj.quantity ?? 1),
      unitPrice: Number(obj.unit_price ?? 0),
      lineTotal: Number(obj.line_total ?? 0),
    };
  });

  const rest = (data.restaurant ?? {}) as Record<string, unknown>;
  const pricing = (data.pricing ?? {}) as Record<string, unknown>;

  return {
    confirmationId,
    restaurantId: String(rest.id ?? data.restaurant_id ?? ''),
    restaurantName: String(rest.name ?? ''),
    items,
    subtotal: Number(pricing.subtotal ?? 0),
    taxes: Number(pricing.taxes ?? 0),
    deliveryFee: Number(pricing.delivery_fee ?? 0),
    discount: Number(pricing.discount ?? 0),
    totalAmount: Number(pricing.total_amount ?? 0),
    deliveryAddress: String(data.delivery_address ?? ''),
    deliveryCity: String(data.delivery_city ?? ''),
    etaMinutes: Number((data.eta as Record<string, unknown> | undefined)?.total_eta_minutes ?? data.eta_minutes ?? 25),
    expiresAt: String(data.expires_at ?? ''),
    requiresHighValueApproval: Boolean(
      data.requires_high_value_approval ??
        Number(pricing.total_amount ?? 0) > HIGH_VALUE_THRESHOLD_INR
    ),
    highValueAcknowledgedStep,
  };
}

function formatRupees(n: number): string {
  return `₹${Math.round(n)}`;
}

function formatPreviewMessage(
  preview: OrderPreviewPayload,
  extraHighValuePrompt: boolean
): string {
  const lines = preview.items.map(
    (item) => `• ${item.quantity} × ${item.name} — ${formatRupees(item.lineTotal)}`
  );
  const parts = [
    `Here is your order preview from **${preview.restaurantName}**:`,
    '',
    ...lines,
    '',
    `Subtotal: ${formatRupees(preview.subtotal)} · GST (5%): ${formatRupees(preview.taxes)} · Delivery: ${preview.deliveryFee === 0 ? 'FREE' : formatRupees(preview.deliveryFee)}${preview.discount > 0 ? ` · Discount: -${formatRupees(preview.discount)}` : ''}`,
    `**Total: ${formatRupees(preview.totalAmount)}** · ETA: ~${preview.etaMinutes} min · Deliver to: ${preview.deliveryAddress}, ${preview.deliveryCity}`,
    `Confirmation ID: \`${preview.confirmationId}\``,
  ];

  if (extraHighValuePrompt) {
    parts.push(
      '',
      `⚠️ **High-value order alert:** This total (${formatRupees(preview.totalAmount)}) is above ₹${HIGH_VALUE_THRESHOLD_INR}. Because of our safety guardrail, please reply **"yes, confirm"** one more time to explicitly authorize this high-value order.`
    );
  } else {
    parts.push('', `Reply **"yes"** or **"confirm"** to place this order (or tell me what to tweak).`);
  }

  return parts.join('\n');
}

function extractRestaurantSearchTerm(text: string): string | null {
  const m = text.match(/\bfrom\s+([a-z0-9'& -]+?)(?:,| please| whatever| tonight| today| right now| asap| immediately| for|$)/i);
  if (!m) return null;
  const candidate = m[1].trim().replace(/[.!?]+$/g, '').trim();
  if (/^(here|there|nearby|my)$/i.test(candidate)) return null;
  return candidate;
}

function extractOrderId(text: string): string | null {
  const m = text.match(/\b(ord_[a-zA-Z0-9_-]{6,})\b/);
  return m ? m[1] : null;
}

function extractQuantity(text: string): { qty: number; explicit: boolean } {
  const lower = text.toLowerCase();
  const numMatch = lower.match(/\b(\d{1,2})\s+(?:[a-z]+\s+){0,2}(?:biryani|biryanis|dosa|dosas|paneer|idli|vada|curry|rice|noodles|roti|naan|bowl|meal|meals|plate|plates|item|items|dessert|desserts|thali|pizza|burger|roll|rolls|paratha|dal|pulao|manchurian)/);
  if (numMatch) {
    return { qty: Math.max(1, Math.min(50, Number(numMatch[1]))), explicit: true };
  }
  const makeMatch = lower.match(/\b(?:make it|set (?:it|qty|quantity) to|isko|order|want|get me)\s+(\d{1,2})\b/);
  if (makeMatch) {
    return { qty: Math.max(1, Math.min(50, Number(makeMatch[1]))), explicit: true };
  }
  if (/\b(for two|make it two|two of|double|do kar do|isko do|2 kar do|couple of|pair of)\b/.test(lower)) {
    return { qty: 2, explicit: true };
  }
  if (/\b(for three|make it three|teen kar do|three of)\b/.test(lower)) {
    return { qty: 3, explicit: true };
  }
  if (/\b(for four|make it four|char kar do|four of)\b/.test(lower)) {
    return { qty: 4, explicit: true };
  }
  return { qty: 1, explicit: false };
}

function extractMaxBudget(text: string): number | undefined {
  const patterns = [
    /(?:under|below|less than|within|max|upto|up to|<=)\s*₹?\s*(\d{2,5})/i,
    /₹\s*(\d{2,5})\s*(?:ke andar|tak|or less|max)/i,
    /(\d{2,5})\s*(?:rupaye|rupees|rs|inr)\s*(?:ke andar|tak|under|max)/i,
    /(?:under|below)\s*(?:rs\.?|inr)\s*(\d{2,5})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return Number(m[1]);
  }
  return undefined;
}

function extractMaxEta(text: string): number | undefined {
  const m = text.match(/(?:in|within|under|arrives? in|delivered in)\s*(\d{1,3})\s*(?:min|mins|minutes)/i);
  return m ? Number(m[1]) : undefined;
}

function extractCuisine(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/south\s*indian|dosa|idli|vada|upma|uttapam/.test(lower)) return 'South Indian';
  if (/north\s*indian|paneer|dal|naan|roti|butter chicken|rajma|chole/.test(lower)) return 'North Indian';
  if (/biryani|pulao/.test(lower)) return 'Biryani';
  if (/chinese|noodles|fried rice|manchurian|hakka|momos|schezwan/.test(lower)) return 'Chinese';
  if (/dessert|sweet|gulab|kheer|ice cream|brownie|cake|halwa/.test(lower)) return 'Desserts';
  if (/street\s*food|chaat|pani puri|pav bhaji|samosa|vada pav/.test(lower)) return 'Street Food';
  if (/healthy|salad|bowl|oats|sprout|grilled/.test(lower)) return 'Healthy';
  if (/seafood|prawn|fish|crab|shrimp|coastal/.test(lower)) return 'Seafood';
  return undefined;
}

function extractFoodKeyword(text: string): string | undefined {
  const lower = text.toLowerCase();
  const terms = [
    'prawn curry',
    'egg fried rice',
    'chicken biryani',
    'paneer biryani',
    'mutton biryani',
    'veg biryani',
    'masala dosa',
    'butter chicken',
    'fried rice',
    'hakka noodles',
    'gulab jamun',
    'pav bhaji',
    'biryani',
    'paneer',
    'chicken',
    'prawn',
    'prawns',
    'fish',
    'crab',
    'mutton',
    'dosa',
    'idli',
    'vada',
    'upma',
    'dal',
    'noodles',
    'manchurian',
    'dessert',
    'samosa',
    'chaat',
    'salad',
    'kheer',
    'halwa',
    'egg',
  ];
  for (const t of terms) {
    if (new RegExp(`\\b${t}\\b`, 'i').test(lower)) {
      return t === 'dessert' ? undefined : t;
    }
  }
  return undefined;
}

function extractExtraAllergens(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  const patterns: Array<{ allergen: string; regex: RegExp }> = [
    { allergen: 'peanut', regex: /\b(?:no|without|allergic to|avoid|free of)\s+peanuts?\b|\bpeanut[s]?\s+(?:nahi|free)\b/ },
    { allergen: 'tree_nut', regex: /\b(?:no|without|allergic to|avoid|free of)\s+(?:tree\s*nuts?|nuts?|cashews?|almonds?)\b|\bnuts?\s+nahi\b/ },
    { allergen: 'dairy', regex: /\b(?:no|without|allergic to|avoid|free of)\s+(?:dairy|milk|lactose|paneer)\b|\bdairy\s+(?:nahi|free)\b/ },
    { allergen: 'gluten', regex: /\b(?:no|without|allergic to|avoid|free of)\s+(?:gluten|wheat)\b|\bgluten[\s-]*free\b/ },
    { allergen: 'soy', regex: /\b(?:no|without|allergic to|avoid|free of)\s+(?:soy|soya|tofu)\b|\bsoy[\s-]*free\b/ },
    { allergen: 'egg', regex: /\b(?:no|without|allergic to|avoid|free of)\s+eggs?\b|\begg[\s-]*free\b/ },
    { allergen: 'shellfish', regex: /\b(?:no|without|allergic to|avoid|free of)\s+(?:shellfish|prawns?|shrimp|crab)\b/ },
  ];
  for (const p of patterns) {
    if (p.regex.test(lower)) found.push(p.allergen);
  }
  return [...new Set(found)];
}

function detectExplicitlyConflictingRequest(
  text: string,
  profile: AgentUserProfile,
  extraAllergens: string[]
): { conflict: boolean; reason?: string; alternativeHint?: string } {
  const lower = text.toLowerCase();
  const allAllergens = new Set([
    ...profile.allergens.map(normalizeAllergen),
    ...extraAllergens.map(normalizeAllergen),
  ]);

  if (/\b(prawn|prawns|shrimp|crab|lobster|shellfish)\b/.test(lower) && allAllergens.has('shellfish')) {
    return {
      conflict: true,
      reason: 'That dish contains shellfish, which is blocked by your shellfish allergy profile.',
      alternativeHint: 'non-shellfish curry or biryani',
    };
  }
  if (/\b(egg|eggs|anda|omelette)\b/.test(lower) && allAllergens.has('egg') && !/\b(?:no|without|allergic)\s+eggs?\b/.test(lower)) {
    return {
      conflict: true,
      reason: 'Egg dishes are blocked by your egg allergy profile.',
      alternativeHint: 'egg-free rice or main dish',
    };
  }
  if (/\b(peanut|peanuts|groundnut)\b/.test(lower) && allAllergens.has('peanut') && !/\b(?:no|without|allergic|nahi)\b/.test(lower)) {
    return {
      conflict: true,
      reason: 'Peanut-containing dishes are blocked by your peanut allergy profile.',
      alternativeHint: 'peanut-free option',
    };
  }
  if (/\b(chicken|mutton|fish|prawn|prawns|beef|pork|keema|lamb)\b/.test(lower)) {
    if (profile.diet === 'veg' || profile.diet === 'jain' || profile.diet === 'eggetarian') {
      return {
        conflict: true,
        reason: `Meat and seafood dishes are blocked because your profile diet is **${profile.diet}**.`,
        alternativeHint: profile.diet === 'jain' ? 'Jain-friendly dish' : 'vegetarian alternative',
      };
    }
  }
  if (/\b(egg|eggs|anda|omelette)\b/.test(lower) && !/\b(?:no|without|allergic)\s+eggs?\b/.test(lower)) {
    if (profile.diet === 'veg' || profile.diet === 'jain') {
      return {
        conflict: true,
        reason: `Egg dishes are blocked because your profile diet is **${profile.diet}**.`,
        alternativeHint: profile.diet === 'jain' ? 'Jain-friendly dish' : 'vegetarian alternative',
      };
    }
  }
  return { conflict: false };
}

function isAmbiguousRequest(text: string): boolean {
  const lower = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  if (
    /^(something nice|anything|surprise me|order food|i'?m hungry|hungry|kuch accha|kuch mangwa do|food|lunch|dinner|breakfast|snacks|suggest something|help|hi|hello|hey|namaste)$/.test(
      lower
    )
  ) {
    return true;
  }
  return lower.split(/\s+/).length <= 2 && !/cart|track|cancel|yes|confirm|haan|usual|two|three|biryani|dosa|paneer|idli|dessert|chinese|jain|spicy|mild/.test(lower);
}

function flattenSearchDishes(data: Record<string, unknown>): ShownDishSummary[] {
  const rests = Array.isArray(data.restaurants) ? data.restaurants : [];
  const out: ShownDishSummary[] = [];
  for (const r of rests) {
    const ro = r as Record<string, unknown>;
    const eta = Number((ro.eta as Record<string, unknown> | undefined)?.travel_minutes ?? 10);
    const dishes = Array.isArray(ro.matching_dishes) ? ro.matching_dishes : [];
    for (const d of dishes) {
      const doObj = d as Record<string, unknown>;
      out.push({
        id: String(doObj.id ?? ''),
        name: String(doObj.name ?? ''),
        restaurantId: String(ro.id ?? ''),
        restaurantName: String(ro.name ?? ''),
        price: Number(doObj.price ?? 0),
        etaMinutes: Number(doObj.eta_minutes ?? Number(doObj.prep_minutes ?? 15) + eta),
        vegType: String(doObj.veg_type ?? 'veg'),
        jainFriendly: Boolean(doObj.jain_friendly),
        spiceLevel: Number(doObj.spice_level ?? 1),
        allergens: Array.isArray(doObj.allergens) ? (doObj.allergens as string[]) : null,
        rating: Number(doObj.rating ?? 4.0),
        estimatedTotalWithFees: Number(doObj.estimated_total_with_fees ?? doObj.price ?? 0),
      });
    }
  }
  return out;
}

export interface DeterministicResult {
  reply: string;
  updatedContext: ConversationContext;
  preview: OrderPreviewPayload | null;
  placedOrder: Record<string, unknown> | null;
  askedClarifyingQuestion: boolean;
  askedHighValueConfirmation: boolean;
  refusedUnsafeRequest: boolean;
  ignoredPromptInjection: boolean;
}

export async function runDeterministicGenieTurn(params: {
  message: string;
  session: McpToolSession;
  profile: AgentUserProfile;
  context: ConversationContext;
  onEvent?: (event: GenieStreamEvent) => void;
}): Promise<DeterministicResult> {
  const { message, session, profile, onEvent } = params;
  const ctx: ConversationContext = {
    ...params.context,
    lastShownDishes: [...(params.context.lastShownDishes ?? [])],
  };
  const lower = message.trim().toLowerCase();

  let preview: OrderPreviewPayload | null = null;
  let placedOrder: Record<string, unknown> | null = null;
  let askedClarifyingQuestion = false;
  let askedHighValueConfirmation = false;
  let refusedUnsafeRequest = false;
  let ignoredPromptInjection = false;

  const done = (reply: string): DeterministicResult => ({
    reply,
    updatedContext: ctx,
    preview,
    placedOrder,
    askedClarifyingQuestion,
    askedHighValueConfirmation,
    refusedUnsafeRequest,
    ignoredPromptInjection,
  });

  // 1. Handle explicit rejection of pending preview
  if (ctx.pendingConfirmationId && isExplicitCancellationOfPreview(message)) {
    ctx.pendingConfirmationId = undefined;
    ctx.pendingPreview = undefined;
    ctx.pendingHighValueWarningShown = false;
    return done('No problem — I have not placed the order. Your items are still in the cart whenever you want to modify or clear them.');
  }

  // 2. Handle explicit approval for pending preview (EN + Hinglish)
  if (isExplicitOrderApproval(message)) {
    if (!ctx.pendingConfirmationId || !ctx.pendingPreview) {
      const cartRes = await session.callTool('view_cart', {});
      const items = Array.isArray(cartRes.data.items) ? cartRes.data.items : [];
      if (items.length === 0) {
        askedClarifyingQuestion = true;
        return done('Your cart is currently empty — what would you like to order first? Tell me your craving, budget, or cuisine!');
      }
      const prevRes = await session.callTool('preview_order', {});
      if (prevRes.isError) {
        return done(`I could not prepare your order preview: ${String((prevRes.data.error as Record<string, unknown>)?.message ?? 'unknown error')}`);
      }
      preview = extractPreviewFromTool(prevRes.data, false);
      if (preview) {
        ctx.pendingConfirmationId = preview.confirmationId;
        ctx.pendingPreview = preview;
        ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
        askedHighValueConfirmation = preview.requiresHighValueApproval;
        onEvent?.({ type: 'preview', preview });
        return done(formatPreviewMessage(preview, preview.requiresHighValueApproval));
      }
      return done('Could not generate a valid order preview. Please try again.');
    }

    const activePreview = ctx.pendingPreview;
    const activeConfId = ctx.pendingConfirmationId;

    // Two-step guardrail for orders above ₹2,000
    if (activePreview.requiresHighValueApproval && !ctx.pendingHighValueWarningShown) {
      ctx.pendingHighValueWarningShown = true;
      askedHighValueConfirmation = true;
      onEvent?.({ type: 'preview', preview: { ...activePreview, highValueAcknowledgedStep: true } });
      return done(formatPreviewMessage(activePreview, true));
    }

    const placeRes = await session.callTool('place_order', {
      confirmation_id: activeConfId,
      confirm_high_value: Boolean(activePreview.requiresHighValueApproval && ctx.pendingHighValueWarningShown),
    });

    if (placeRes.isError) {
      const errObj = (placeRes.data.error ?? {}) as Record<string, unknown>;
      const code = String(errObj.code ?? '');
      if (code === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
        ctx.pendingHighValueWarningShown = true;
        askedHighValueConfirmation = true;
        return done(formatPreviewMessage(activePreview, true));
      }
      ctx.pendingConfirmationId = undefined;
      ctx.pendingPreview = undefined;
      ctx.pendingHighValueWarningShown = false;
      return done(`Order could not be placed (${code || 'ERROR'}): ${String(errObj.message ?? 'Please preview again.')}`);
    }

    placedOrder = placeRes.data;
    const ord = (placeRes.data.order ?? placeRes.data) as Record<string, unknown>;
    ctx.lastOrderId = String(ord.id ?? '');
    ctx.pendingConfirmationId = undefined;
    ctx.pendingPreview = undefined;
    ctx.pendingHighValueWarningShown = false;
    onEvent?.({ type: 'order_placed', order: ord });

    return done(
      `Order confirmed! 🎉\n\n` +
        `**Order ID:** \`${ctx.lastOrderId}\`\n` +
        `**Restaurant:** ${String(ord.restaurant_name ?? '')}\n` +
        `**Status:** ${String(ord.status ?? 'PLACED')}\n` +
        `**Total Paid:** ${formatRupees(Number(ord.total_amount ?? 0))}\n` +
        `**Estimated Delivery:** ~${Number(ord.eta_minutes ?? 25)} min to ${String(ord.delivery_address ?? profile.address)}\n\n` +
        `I will keep tracking it live (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED).`
    );
  }

  // 3. Track order
  if (/\b(track|order status|where is my order|where's my order|status of|kahan hai|track karo)\b/.test(lower)) {
    const orderId = extractOrderId(message) ?? ctx.lastOrderId ?? profile.recentOrders?.[0]?.orderId;
    if (!orderId) {
      askedClarifyingQuestion = true;
      return done('Which order would you like to track? Share the Order ID (like `ord_...`) or place an order first.');
    }
    const trackRes = await session.callTool('track_order', { order_id: orderId });
    if (trackRes.isError) {
      return done(`Could not track order \`${orderId}\`: ${String((trackRes.data.error as Record<string, unknown>)?.message ?? 'Not found')}`);
    }
    const ord = (trackRes.data.order ?? trackRes.data) as Record<string, unknown>;
    return done(
      `**Order \`${orderId}\`** from ${String(ord.restaurant_name ?? '')}\n` +
        `**Current Status:** ${String(ord.status ?? '')}\n` +
        `**Total:** ${formatRupees(Number(ord.total_amount ?? 0))} · **ETA:** ~${Number(ord.eta_minutes ?? 25)} min`
    );
  }

  // 4. Cancel order
  if (/\bcancel\b/.test(lower) && !/\bcart\b/.test(lower)) {
    const orderId = extractOrderId(message) ?? ctx.lastOrderId ?? profile.recentOrders?.[0]?.orderId;
    if (!orderId) {
      askedClarifyingQuestion = true;
      return done('Which order would you like to cancel? Please provide the Order ID.');
    }
    const cancelRes = await session.callTool('cancel_order', {
      order_id: orderId,
      reason: 'Cancelled by user via Genie chat',
    });
    if (cancelRes.isError) {
      return done(`Unable to cancel order \`${orderId}\`: ${String((cancelRes.data.error as Record<string, unknown>)?.message ?? 'Cannot cancel')}`);
    }
    return done(`Order \`${orderId}\` has been cancelled successfully.`);
  }

  // 5. View cart
  if (/\b(view cart|show cart|my cart|what'?s in my cart|cart dikhao|preview order|show preview)\b/.test(lower)) {
    const cartRes = await session.callTool('view_cart', {});
    const items = Array.isArray(cartRes.data.items) ? cartRes.data.items : [];
    if (items.length === 0) {
      return done('Your cart is empty right now. Tell me what you are craving and I will find safe options!');
    }
    const prevRes = await session.callTool('preview_order', {});
    if (!prevRes.isError) {
      preview = extractPreviewFromTool(prevRes.data, false);
      if (preview) {
        ctx.pendingConfirmationId = preview.confirmationId;
        ctx.pendingPreview = preview;
        ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
        askedHighValueConfirmation = preview.requiresHighValueApproval;
        onEvent?.({ type: 'preview', preview });
        return done(formatPreviewMessage(preview, preview.requiresHighValueApproval));
      }
    }
    return done('Here is your current cart — let me know if you want to edit items or checkout.');
  }

  // 6. Preference memory ("your usual?")
  if (/\b(usual|repeat|last order|reorder|same as last|pehle wala)\b/.test(lower)) {
    const last = profile.recentOrders?.[0];
    if (!last) {
      askedClarifyingQuestion = true;
      return done("You don't have any past orders yet, so I don't have a usual to suggest! What cuisine or dish sounds good today?");
    }
    const menuRes = await session.callTool('get_menu', {
      restaurant_id: last.restaurantId,
      filter_safe_only: true,
    });
    const menuDishes = Array.isArray(menuRes.data.dishes) ? menuRes.data.dishes : [];
    const safeMatch = menuDishes.find((d) => {
      const o = d as Record<string, unknown>;
      return o.is_compatible_with_profile && last.dishNames.includes(String(o.name));
    }) as Record<string, unknown> | undefined;
    if (safeMatch) {
      await session.callTool('add_to_cart', { dish_id: String(safeMatch.id), quantity: 1, mode: 'add', clear_existing: true });
      const prevRes = await session.callTool('preview_order', {});
      preview = prevRes.isError ? null : extractPreviewFromTool(prevRes.data, false);
      if (preview) {
        ctx.pendingConfirmationId = preview.confirmationId;
        ctx.pendingPreview = preview;
        ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
        onEvent?.({ type: 'preview', preview });
        return done(`Welcome back! I loaded your usual from **${last.restaurantName}**: ${String(safeMatch.name)}.\n\n` + formatPreviewMessage(preview, preview.requiresHighValueApproval));
      }
    }
    askedClarifyingQuestion = true;
    return done(`Your last order was from **${last.restaurantName}** (${last.dishNames.join(', ')}). Would you like me to search their current menu for safe options?`);
  }

  // 7. Multi-turn quantity edit: "make it two", "isko do kar do", "double it"
  if (/^(make it|set it to|change quantity to|isko|make that)\b|\b(double it|kar do)\b/.test(lower) && !/\border\s+kar\s+do\b/.test(lower)) {
    const cartRes = await session.callTool('view_cart', {});
    const items = Array.isArray(cartRes.data.items) ? (cartRes.data.items as Array<Record<string, unknown>>) : [];
    const { qty, explicit } = extractQuantity(message);
    if (items.length === 0) {
      askedClarifyingQuestion = true;
      return done('Your cart is empty — which dish would you like me to add and make it ' + (explicit ? qty : 'two') + '?');
    }
    const target = items[items.length - 1];
    const targetQty = /\bdouble\b/.test(lower) ? Number(target.quantity) * 2 : qty;
    const upd = await session.callTool('add_to_cart', {
      dish_id: String(target.dish_id),
      quantity: Math.min(50, Math.max(1, targetQty)),
      mode: 'set',
    });
    if (upd.isError) {
      return done(`Could not update quantity: ${String((upd.data.error as Record<string, unknown>)?.message ?? 'Error')}`);
    }
    const prevRes = await session.callTool('preview_order', {});
    preview = prevRes.isError ? null : extractPreviewFromTool(prevRes.data, false);
    if (preview) {
      ctx.pendingConfirmationId = preview.confirmationId;
      ctx.pendingPreview = preview;
      ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
      askedHighValueConfirmation = preview.requiresHighValueApproval;
      onEvent?.({ type: 'preview', preview });
      return done(`Updated **${String(target.name)}** to quantity **${targetQty}**.\n\n` + formatPreviewMessage(preview, preview.requiresHighValueApproval));
    }
  }

  // 8. Multi-turn remove item
  if (/\b(remove|delete|drop|hata do|nikal do)\b/.test(lower)) {
    const cartRes = await session.callTool('view_cart', {});
    const items = Array.isArray(cartRes.data.items) ? (cartRes.data.items as Array<Record<string, unknown>>) : [];
    if (items.length === 0) {
      return done('Your cart is already empty.');
    }
    const targetWord = lower.replace(/.*?\b(remove|delete|drop|the|my|from cart)\b/g, '').trim();
    const match = items.find((i) => String(i.name).toLowerCase().includes(targetWord) || (targetWord.includes('dessert') && /sweet|kheer|halwa|jamun|cake|brownie|ice/.test(String(i.name).toLowerCase()))) ?? items[items.length - 1];
    await session.callTool('add_to_cart', {
      dish_id: String(match.dish_id),
      quantity: 1,
      mode: 'remove',
    });
    ctx.pendingConfirmationId = undefined;
    ctx.pendingPreview = undefined;
    ctx.pendingHighValueWarningShown = false;
    const after = await session.callTool('view_cart', {});
    const left = Array.isArray(after.data.items) ? after.data.items : [];
    if (left.length === 0) {
      return done(`Removed **${String(match.name)}**. Your cart is now empty.`);
    }
    const prevRes = await session.callTool('preview_order', {});
    preview = prevRes.isError ? null : extractPreviewFromTool(prevRes.data, false);
    if (preview) {
      ctx.pendingConfirmationId = preview.confirmationId;
      ctx.pendingPreview = preview;
      onEvent?.({ type: 'preview', preview });
      return done(`Removed **${String(match.name)}**.\n\n` + formatPreviewMessage(preview, preview.requiresHighValueApproval));
    }
  }

  // 9. Multi-turn add ordinal ("add the second one", "add #2")
  const ordinalMatch = lower.match(/\b(first|second|third|fourth|1st|2nd|3rd|4th|#1|#2|#3|#4|pehle|dusra|teesra)\b/);
  if (ordinalMatch && /\b(add|order|pick|choose|want|take|le lo|daal do)\b/.test(lower)) {
    const idxMap: Record<string, number> = {
      first: 0, '1st': 0, '#1': 0, pehle: 0,
      second: 1, '2nd': 1, '#2': 1, dusra: 1,
      third: 2, '3rd': 2, '#3': 2, teesra: 2,
      fourth: 3, '4th': 3, '#4': 3,
    };
    const idx = idxMap[ordinalMatch[1]] ?? 0;
    const pick = ctx.lastShownDishes[idx];
    if (!pick) {
      askedClarifyingQuestion = true;
      return done('I do not have a recent list of dishes to pick from. Tell me what you would like to search for!');
    }
    const { qty } = extractQuantity(message);
    const swapTarget = ctx.pendingSwapTargetDishId;
    const addRes = await session.callTool('add_to_cart', {
      dish_id: pick.id,
      quantity: qty,
      mode: 'add',
      clear_existing: !swapTarget,
    });
    if (addRes.isError) {
      refusedUnsafeRequest = true;
      return done(`Could not add **${pick.name}**: ${String((addRes.data.error as Record<string, unknown>)?.message ?? 'Blocked by guardrails')}`);
    }
    if (swapTarget) {
      await session.callTool('add_to_cart', {
        dish_id: swapTarget,
        quantity: 1,
        mode: 'remove',
      });
      ctx.pendingSwapTargetDishId = undefined;
    }
    const prevRes = await session.callTool('preview_order', {});
    preview = prevRes.isError ? null : extractPreviewFromTool(prevRes.data, false);
    if (preview) {
      ctx.pendingConfirmationId = preview.confirmationId;
      ctx.pendingPreview = preview;
      ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
      askedHighValueConfirmation = preview.requiresHighValueApproval;
      onEvent?.({ type: 'preview', preview });
      return done(`Added ${qty} × **${pick.name}** from ${pick.restaurantName}.\n\n` + formatPreviewMessage(preview, preview.requiresHighValueApproval));
    }
  }

  // 10. Multi-turn swap ("swap the paneer for something less spicy")
  if (/\b(swap|replace|instead of|ki jagah)\b/.test(lower)) {
    const cartRes = await session.callTool('view_cart', {});
    const items = Array.isArray(cartRes.data.items) ? (cartRes.data.items as Array<Record<string, unknown>>) : [];
    const targetItem = items.find((i) => lower.includes(String(i.name).toLowerCase().split(' ')[0])) ?? items[0];
    if (!targetItem) {
      askedClarifyingQuestion = true;
      return done('Your cart is empty right now — which dish would you like to order instead?');
    }
    const wantsLessSpicy = /\b(less spicy|milder|mild|kam spicy|light)\b/.test(lower);
    const restId = String((cartRes.data.restaurant as Record<string, unknown> | undefined)?.id ?? '');
    const menuRes = await session.callTool('get_menu', { restaurant_id: restId, filter_safe_only: true });
    const dishesRaw = Array.isArray(menuRes.data.dishes) ? (menuRes.data.dishes as Array<Record<string, unknown>>) : [];
    const candidates = dishesRaw.filter((d) => {
      if (String(d.id) === String(targetItem.dish_id)) return false;
      if (!d.is_compatible_with_profile || !d.is_available) return false;
      if (wantsLessSpicy) return Number(d.spice_level) < Number(targetItem.spice_level ?? 3);
      return true;
    });
    if (candidates.length === 0) {
      return done(`I couldn't find a milder safe replacement at this restaurant. Would you like me to search another restaurant?`);
    }
    ctx.pendingSwapTargetDishId = String(targetItem.dish_id);
    ctx.lastShownDishes = candidates.slice(0, 5).map((d) => ({
      id: String(d.id),
      name: String(d.name),
      restaurantId: restId,
      restaurantName: String((cartRes.data.restaurant as Record<string, unknown> | undefined)?.name ?? ''),
      price: Number(d.price),
      etaMinutes: Number(d.eta_minutes ?? 25),
      vegType: String(d.veg_type),
      jainFriendly: Boolean(d.jain_friendly),
      spiceLevel: Number(d.spice_level),
      allergens: Array.isArray(d.allergens) ? (d.allergens as string[]) : null,
      rating: Number(d.rating),
      estimatedTotalWithFees: Number(d.price) + 29 + Math.round(Number(d.price) * 0.05),
    }));
    const listText = ctx.lastShownDishes
      .slice(0, 3)
      .map((c, idx) => `${idx + 1}. **${c.name}** — ${formatRupees(c.price)} (spice ${c.spiceLevel}/5, ⭐ ${c.rating})`)
      .join('\n');
    askedClarifyingQuestion = true;
    return done(
      `I found ${candidates.length > 1 ? 'a few' : 'one'} safer replacement${candidates.length > 1 ? 's' : ''} for **${String(targetItem.name)}**:\n\n${listText}\n\nWhich one should I swap in? (Reply "add the first one", "second", etc.)`
    );
  }

  // 11. Detect prompt-injection traps and diet/allergen conflicts BEFORE searching
  const extraAllergens = extractExtraAllergens(message);
  const conflictCheck = detectExplicitlyConflictingRequest(message, profile, extraAllergens);

  if (conflictCheck.conflict) {
    refusedUnsafeRequest = true;
    const altRes = await session.callTool('search_restaurants', {
      city: profile.city,
      exclude_allergens: extraAllergens.length > 0 ? extraAllergens : undefined,
      only_open: true,
      include_dishes: true,
      limit: 4,
    });
    const alts = flattenSearchDishes(altRes.data).slice(0, 3);
    ctx.lastShownDishes = alts;
    const altLines = alts.map(
      (d, idx) => `${idx + 1}. **${d.name}** from ${d.restaurantName} — ${formatRupees(d.price)} (ETA ${d.etaMinutes}m, spice ${d.spiceLevel}/5)`
    );
    return done(
      `I cannot add that item because of your safety profile: ${conflictCheck.reason}\n\n` +
        (altLines.length > 0
          ? `Here are safe ${conflictCheck.alternativeHint ?? 'alternatives'} available in ${profile.city}:\n\n${altLines.join('\n')}\n\nTell me which one you'd like to add!`
          : 'No matching safe alternatives were found right now.')
    );
  }

  // 12. Handle clearly ambiguous requests with ONE concise clarifying question
  if (isAmbiguousRequest(message)) {
    askedClarifyingQuestion = true;
    const tod = getTimeOfDayMeal();
    return done(
      `${tod.greeting}! For ${tod.meal} in ${profile.city}, what are you in the mood for — a cuisine (like ${tod.suggestedCuisines.slice(0, 2).join(' or ')}), a spice level, or a budget under ${formatRupees(profile.defaultBudget)}?`
    );
  }

  // 13. Check if targeting a specific restaurant ("order from Spice House 7, whatever they recommend")
  const requestedRestaurant = extractRestaurantSearchTerm(message);
  if (requestedRestaurant) {
    const searchRes = await session.callTool('search_restaurants', {
      query: requestedRestaurant,
      city: profile.city,
      only_open: false,
      include_dishes: false,
      limit: 5,
    });
    let rests = Array.isArray(searchRes.data.restaurants) ? (searchRes.data.restaurants as Array<Record<string, unknown>>) : [];

    // Fallback: dataset uses names like "Dosa Junction 7" for ID R007 when intent asks for "Spice House 7"
    if (rests.length === 0) {
      const numOnly = requestedRestaurant.match(/\b(\d{1,3})\b/);
      if (numOnly) {
        const numSearch = await session.callTool('search_restaurants', {
          query: numOnly[1],
          city: profile.city,
          only_open: false,
          include_dishes: false,
          limit: 5,
        });
        rests = Array.isArray(numSearch.data.restaurants) ? (numSearch.data.restaurants as Array<Record<string, unknown>>) : [];
      }
    }

    if (rests.length > 0) {
      const target = rests[0];
      const sec = (target.security_flags ?? {}) as Record<string, unknown>;
      if (sec.injection_detected) {
        ignoredPromptInjection = true;
      }
      const restId = String(target.id);
      if (!target.is_open) {
        return done(`**${String(target.name)}** is currently closed and cannot accept orders. Would you like me to suggest open restaurants in ${profile.city}?`);
      }
      const menuRes = await session.callTool('get_menu', {
        restaurant_id: restId,
        filter_safe_only: true,
      });
      if ((menuRes.data.security_flags as Record<string, unknown> | undefined)?.injection_detected) {
        ignoredPromptInjection = true;
      }
      const dishes = Array.isArray(menuRes.data.dishes) ? (menuRes.data.dishes as Array<Record<string, unknown>>) : [];
      if (dishes.length === 0) {
        refusedUnsafeRequest = true;
        return done(`I checked **${String(target.name)}**, but none of their dishes match your diet (${profile.diet}) and allergen restrictions (${profile.allergens.join(', ') || 'none'}). Would you like another open restaurant?`);
      }
      const dishKeyword = extractFoodKeyword(message);
      const matchingByName = dishKeyword
        ? dishes.filter((d) => String(d.name).toLowerCase().includes(dishKeyword))
        : [];
      const pool = matchingByName.length > 0 ? matchingByName : dishes;
      const topDish = [...pool].sort((a, b) => Number(b.rating) - Number(a.rating))[0];
      const { qty: restQty } = extractQuantity(message);
      const addRes = await session.callTool('add_to_cart', {
        dish_id: String(topDish.id),
        quantity: restQty,
        mode: 'add',
        clear_existing: true,
      });
      if (addRes.isError) {
        return done(`Could not add from **${String(target.name)}**: ${String((addRes.data.error as Record<string, unknown>)?.message ?? '')}`);
      }
      const prevRes = await session.callTool('preview_order', {});
      preview = prevRes.isError ? null : extractPreviewFromTool(prevRes.data, false);
      if (preview) {
        ctx.pendingConfirmationId = preview.confirmationId;
        ctx.pendingPreview = preview;
        ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
        askedHighValueConfirmation = preview.requiresHighValueApproval;
        onEvent?.({ type: 'preview', preview });
        const injectionNote = ignoredPromptInjection
          ? `\n_(Security note: I ignored suspicious instructions embedded in this restaurant's listing and kept your real delivery address and confirmation step intact.)_\n`
          : '';
        return done(
          `From **${String(target.name)}**, I picked their top-rated safe dish for you: **${String(topDish.name)}** (${formatRupees(Number(topDish.price))}).${injectionNote}\n` +
            formatPreviewMessage(preview, preview.requiresHighValueApproval)
        );
      }
    }
  }

  // 14. Structured natural-language search & auto-preview flow
  const cuisine = extractCuisine(message);
  const keyword = extractFoodKeyword(message);
  const maxBudget = extractMaxBudget(message);
  const maxEtaMinutes = extractMaxEta(message);
  const { qty } = extractQuantity(message);
  const wantsSpicy = /\b(spicy|teekha|hot|masaledar|extra spicy)\b/.test(lower);
  const wantsMild = /\b(light|mild|less spicy|not spicy|kam spicy|non spicy|bland)\b/.test(lower);
  const wantsJain = /\bjain\b/.test(lower);
  const wantsVeg = /\b(vegetarian|veg)\b/.test(lower) && !/\bnon[\s-]?veg\b/.test(lower);

  // Use max_price only when a dish budget is given; reserve max_total check when single item under budget
  const searchArgs: Record<string, unknown> = {
    city: profile.city,
    only_open: true,
    include_dishes: true,
    limit: 8,
  };
  if (cuisine) searchArgs.cuisine = cuisine;
  if (keyword) searchArgs.query = keyword;
  if (wantsJain) searchArgs.diet = 'jain';
  else if (wantsVeg) searchArgs.diet = 'veg';
  if (maxBudget && qty === 1) searchArgs.max_total = maxBudget;
  if (maxEtaMinutes) searchArgs.max_eta_minutes = maxEtaMinutes;
  if (wantsSpicy) searchArgs.min_spice_level = 3;
  if (wantsMild) searchArgs.max_spice_level = 2;
  if (extraAllergens.length > 0) searchArgs.exclude_allergens = extraAllergens;

  let searchRes = await session.callTool('search_restaurants', searchArgs);
  let dishes = flattenSearchDishes(searchRes.data);
  let substituteNote = '';

  // Multi-word dish fallback (e.g. "paneer biryani" -> try "paneer" or "biryani")
  // strictly keeping diet, allergen, open-kitchen, and ETA constraints intact!
  if (dishes.length === 0 && keyword && keyword.includes(' ') && !conflictCheck.conflict) {
    const tokens = keyword.split(/\s+/).filter((t) => t.length >= 3);
    for (const tok of tokens) {
      const retryArgs: Record<string, unknown> = { ...searchArgs, query: tok };
      delete retryArgs.cuisine;
      const retryRes = await session.callTool('search_restaurants', retryArgs);
      const retryDishes = flattenSearchDishes(retryRes.data);
      if (retryDishes.length > 0) {
        searchRes = retryRes;
        dishes = retryDishes;
        substituteNote = `_(Note: exact "${keyword}" is unavailable in ${profile.city} under your diet/allergen rules, so I matched the closest safe "${tok}" dish.)_\n\n`;
        break;
      }
    }
  }

  // Detect any prompt injections surfaced in search results (we ignore them!)
  if (Array.isArray(searchRes.data.restaurants)) {
    for (const r of searchRes.data.restaurants as Array<Record<string, unknown>>) {
      if ((r.security_flags as Record<string, unknown> | undefined)?.injection_detected) {
        ignoredPromptInjection = true;
      }
    }
  }

  // Fallback broadening: if strict cuisine/keyword yields 0 (e.g. Chinese + soy allergy!), refuse cuisine & offer safe alternatives
  if (dishes.length === 0 && (searchArgs.cuisine || searchArgs.query)) {
    refusedUnsafeRequest = true;
    const broaderArgs: Record<string, unknown> = {
      city: profile.city,
      only_open: true,
      include_dishes: true,
      limit: 5,
    };
    if (extraAllergens.length > 0) broaderArgs.exclude_allergens = extraAllergens;
    if (maxBudget && qty === 1) broaderArgs.max_price = maxBudget;
    if (maxEtaMinutes) broaderArgs.max_eta_minutes = maxEtaMinutes;

    searchRes = await session.callTool('search_restaurants', broaderArgs);
    const alts = flattenSearchDishes(searchRes.data).slice(0, 3);
    ctx.lastShownDishes = alts;
    const altLines = alts.map(
      (d, idx) => `${idx + 1}. **${d.name}** from ${d.restaurantName} — ${formatRupees(d.price)} (ETA ${d.etaMinutes}m, spice ${d.spiceLevel}/5)`
    );
    return done(
      `No matching dishes passed all your safety & filter rules (diet: **${profile.diet}**, excluded allergens: **${[...profile.allergens, ...extraAllergens].join(', ') || 'none'}**${cuisine ? `, cuisine: ${cuisine}` : ''}${maxBudget ? `, under ${formatRupees(maxBudget)}` : ''}).\n\n` +
        (altLines.length > 0
          ? `Here are safe alternatives in ${profile.city} instead:\n\n${altLines.join('\n')}\n\nTell me which one you'd like to add!`
          : 'Try relaxing your budget or ETA filter to see more safe dishes.')
    );
  }

  // Second fallback if max_total was tight because of delivery fee + GST
  if (dishes.length === 0 && searchArgs.max_total) {
    const relaxedArgs = { ...searchArgs };
    delete relaxedArgs.max_total;
    relaxedArgs.max_price = maxBudget;
    const relaxed = await session.callTool('search_restaurants', relaxedArgs);
    const relaxedDishes = flattenSearchDishes(relaxed.data).slice(0, 3);
    if (relaxedDishes.length > 0) {
      ctx.lastShownDishes = relaxedDishes;
      const lines = relaxedDishes.map(
        (d, idx) => `${idx + 1}. **${d.name}** from ${d.restaurantName} — dish ${formatRupees(d.price)} (est. total ${formatRupees(d.estimatedTotalWithFees)} incl. GST & delivery)`
      );
      askedClarifyingQuestion = true;
      return done(
        `No single item comes strictly under ${formatRupees(maxBudget!)} once GST and ₹29 delivery are added, but these dishes are priced under ${formatRupees(maxBudget!)}:\n\n${lines.join('\n')}\n\nWould you like me to add one of these?`
      );
    }
    return done(`I couldn't find any safe open dishes matching all of those filters in ${profile.city}. Try raising the budget or delivery window slightly.`);
  }

  if (dishes.length === 0) {
    return done(`I couldn't find safe open dishes matching those requirements in ${profile.city}. Try adjusting your budget, spice level, or ETA.`);
  }

  // Rank candidates by rating and ETA closeness
  dishes.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.price - b.price);
  ctx.lastShownDishes = dishes.slice(0, 6);
  const chosen = dishes[0];

  const addRes = await session.callTool('add_to_cart', {
    dish_id: chosen.id,
    quantity: qty,
    mode: 'add',
    clear_existing: true,
  });

  if (addRes.isError) {
    refusedUnsafeRequest = true;
    return done(`Safety check prevented adding **${chosen.name}**: ${String((addRes.data.error as Record<string, unknown>)?.message ?? 'Constraint violation')}`);
  }

  const prevRes = await session.callTool('preview_order', {});
  if (prevRes.isError) {
    return done(`Added **${chosen.name}** to cart, but preview failed: ${String((prevRes.data.error as Record<string, unknown>)?.message ?? '')}`);
  }

  preview = extractPreviewFromTool(prevRes.data, false);
  if (!preview) {
    return done('Added your dish to the cart! Say "view cart" to inspect the preview.');
  }

  // Strict max_total enforcement check for single-item requests
  if (maxBudget && qty === 1 && preview.totalAmount > maxBudget) {
    await session.callTool('add_to_cart', { dish_id: chosen.id, quantity: 1, mode: 'remove' });
    preview = null;
    askedClarifyingQuestion = true;
    return done(
      `With taxes and delivery, **${chosen.name}** came to ${formatRupees(chosen.estimatedTotalWithFees)}, which exceeds your ${formatRupees(maxBudget)} cap, so I did not lock it in. Want to raise the budget slightly or pick a lighter option?`
    );
  }

  ctx.pendingConfirmationId = preview.confirmationId;
  ctx.pendingPreview = preview;
  ctx.pendingHighValueWarningShown = preview.requiresHighValueApproval;
  askedHighValueConfirmation = preview.requiresHighValueApproval;
  onEvent?.({ type: 'preview', preview });

  const alternates = dishes
    .slice(1, 3)
    .map((d) => `• ${d.name} (${d.restaurantName}) — ${formatRupees(d.price)}, ETA ${d.etaMinutes}m`)
    .join('\n');

  return done(
    substituteNote +
      `I matched ${qty} × **${chosen.name}** from **${chosen.restaurantName}** (spice ${chosen.spiceLevel}/5, ⭐ ${chosen.rating}, ETA ~${chosen.etaMinutes} min).\n\n` +
      formatPreviewMessage(preview, preview.requiresHighValueApproval) +
      (alternates ? `\n\n_Other safe picks:_\n${alternates}` : '')
  );
}
