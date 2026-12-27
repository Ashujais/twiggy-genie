import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  AppError,
  calculateOrderPricing,
  ERROR_CODES,
  isDishCompatibleWithDiet,
  isDishSafeForAllergens,
  type DishVegType,
} from '@twiggy/shared';
import {
  dishes,
  groupOrderItems,
  groupOrderMembers,
  groupOrders,
  restaurants,
  type TwiggyDatabase,
} from '@twiggy/database';
import type { AuthenticatedUser } from '@twiggy/mcp-server';
import type { CommerceService } from './commerce-service.js';

function makeShareCode(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export class GroupOrderService {
  constructor(
    private readonly db: TwiggyDatabase,
    private readonly commerce: CommerceService
  ) {}

  async createGroupOrder(host: AuthenticatedUser, input: { title: string; restaurantId?: string }) {
    if (input.restaurantId) {
      const [r] = await this.db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, input.restaurantId))
        .limit(1);
      if (!r) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Restaurant not found.');
      if (!r.isOpen) throw new AppError(409, ERROR_CODES.RESTAURANT_CLOSED, 'Closed restaurant cannot start a group order.');
    }

    const id = `grp_${crypto.randomBytes(10).toString('hex')}`;
    const code = makeShareCode();
    const expiresAt = new Date(Date.now() + 6 * 3600 * 1000);

    await this.db.transaction(async (tx) => {
      await tx.insert(groupOrders).values({
        id,
        code,
        hostUserId: host.id,
        restaurantId: input.restaurantId ?? null,
        title: input.title.trim(),
        status: 'OPEN',
        expiresAt,
      });
      await tx.insert(groupOrderMembers).values({
        id: `gm_${crypto.randomBytes(8).toString('hex')}`,
        groupOrderId: id,
        userId: host.id,
        displayName: host.name,
      });
    });

    return this.getByCode(host, code);
  }

  async listMyGroupOrders(user: AuthenticatedUser) {
    const memberships = await this.db
      .select({ groupOrderId: groupOrderMembers.groupOrderId })
      .from(groupOrderMembers)
      .where(eq(groupOrderMembers.userId, user.id));
    const ids = memberships.map((m) => m.groupOrderId);
    const out = [];
    for (const id of ids) {
      const [g] = await this.db
        .select()
        .from(groupOrders)
        .where(eq(groupOrders.id, id))
        .orderBy(desc(groupOrders.createdAt))
        .limit(1);
      if (g) out.push(await this.getByCode(user, g.code));
    }
    return { groupOrders: out };
  }

  async getByCode(viewer: AuthenticatedUser, codeRaw: string) {
    const code = codeRaw.trim().toUpperCase();
    const [g] = await this.db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.code, code))
      .limit(1);

    if (!g) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, `Group order "${code}" not found.`);
    }

    const members = await this.db
      .select()
      .from(groupOrderMembers)
      .where(eq(groupOrderMembers.groupOrderId, g.id));

    const isMember = members.some((m) => m.userId === viewer.id);
    const memberMap = new Map(members.map((m) => [m.userId, m.displayName]));

    const rest = g.restaurantId
      ? (
          await this.db
            .select({ id: restaurants.id, name: restaurants.name, cuisine: restaurants.cuisine, isOpen: restaurants.isOpen })
            .from(restaurants)
            .where(eq(restaurants.id, g.restaurantId))
            .limit(1)
        )[0] ?? null
      : null;

    const rawItems = await this.db
      .select()
      .from(groupOrderItems)
      .where(eq(groupOrderItems.groupOrderId, g.id));

    const enrichedItems = [];
    for (const it of rawItems) {
      const [d] = await this.db.select().from(dishes).where(eq(dishes.id, it.dishId)).limit(1);
      if (!d) continue;
      enrichedItems.push({
        id: it.id,
        dishId: d.id,
        dishName: d.name,
        quantity: it.quantity,
        unitPrice: d.price,
        lineTotal: d.price * it.quantity,
        addedByUserId: it.userId,
        addedByName: memberMap.get(it.userId) ?? 'Guest',
        isMine: it.userId === viewer.id,
      });
    }

    const pricing = calculateOrderPricing(
      enrichedItems.map((i) => ({ dishId: i.dishId, unitPrice: i.unitPrice, quantity: i.quantity }))
    );

    return {
      id: g.id,
      code: g.code,
      title: g.title,
      status: g.status,
      isHost: g.hostUserId === viewer.id,
      isMember,
      restaurant: rest,
      members: members.map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        isHost: m.userId === g.hostUserId,
      })),
      items: enrichedItems,
      pricing,
      expiresAt: g.expiresAt.toISOString(),
      placedOrderId: g.placedOrderId,
    };
  }

  async joinByCode(user: AuthenticatedUser, codeRaw: string) {
    const code = codeRaw.trim().toUpperCase();
    const [g] = await this.db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.code, code))
      .limit(1);

    if (!g) throw new AppError(404, ERROR_CODES.NOT_FOUND, `Group order "${code}" not found.`);
    if (g.status !== 'OPEN') throw new AppError(409, ERROR_CODES.CONFLICT, 'This group order is no longer open.');

    await this.db
      .insert(groupOrderMembers)
      .values({
        id: `gm_${crypto.randomBytes(8).toString('hex')}`,
        groupOrderId: g.id,
        userId: user.id,
        displayName: user.name,
      })
      .onConflictDoNothing();

    return this.getByCode(user, code);
  }

  async addItem(user: AuthenticatedUser, codeRaw: string, dishId: string, quantity: number) {
    const code = codeRaw.trim().toUpperCase();
    const [g] = await this.db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.code, code))
      .limit(1);

    if (!g) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Group order not found.');
    if (g.status !== 'OPEN') throw new AppError(409, ERROR_CODES.CONFLICT, 'Group order is locked.');

    const [member] = await this.db
      .select()
      .from(groupOrderMembers)
      .where(and(eq(groupOrderMembers.groupOrderId, g.id), eq(groupOrderMembers.userId, user.id)))
      .limit(1);
    if (!member) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Join the group order first before adding items.');
    }

    const [d] = await this.db.select().from(dishes).where(eq(dishes.id, dishId)).limit(1);
    if (!d || !d.isAvailable) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Dish not found or unavailable.');

    const [r] = await this.db.select().from(restaurants).where(eq(restaurants.id, d.restaurantId)).limit(1);
    if (!r || !r.isOpen) throw new AppError(409, ERROR_CODES.RESTAURANT_CLOSED, 'Restaurant is closed.');

    if (g.restaurantId && g.restaurantId !== r.id) {
      throw new AppError(409, ERROR_CODES.MULTI_RESTAURANT_CART, `This group order is locked to another restaurant.`);
    }

    // Enforce participant's own dietary and allergen safety!
    const dietCheck = isDishCompatibleWithDiet(
      { vegType: d.vegType as DishVegType, jainFriendly: d.jainFriendly },
      user.profile.diet
    );
    if (!dietCheck.ok) throw new AppError(422, ERROR_CODES.DIET_VIOLATION, dietCheck.reason!);

    const allergenCheck = isDishSafeForAllergens(
      { allergens: d.allergens, allergensKnown: d.allergensKnown, name: d.name },
      user.profile.allergens
    );
    if (!allergenCheck.ok) {
      throw new AppError(422, allergenCheck.code ?? ERROR_CODES.ALLERGEN_VIOLATION, allergenCheck.reason!);
    }

    await this.db.transaction(async (tx) => {
      if (!g.restaurantId) {
        await tx
          .update(groupOrders)
          .set({ restaurantId: r.id })
          .where(eq(groupOrders.id, g.id));
      }
      await tx.insert(groupOrderItems).values({
        id: `gi_${crypto.randomBytes(8).toString('hex')}`,
        groupOrderId: g.id,
        userId: user.id,
        dishId: d.id,
        quantity,
      });
    });

    return this.getByCode(user, code);
  }

  async removeItem(user: AuthenticatedUser, codeRaw: string, itemId: string) {
    const code = codeRaw.trim().toUpperCase();
    const [g] = await this.db.select().from(groupOrders).where(eq(groupOrders.code, code)).limit(1);
    if (!g) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Group order not found.');

    const [item] = await this.db
      .select()
      .from(groupOrderItems)
      .where(and(eq(groupOrderItems.id, itemId), eq(groupOrderItems.groupOrderId, g.id)))
      .limit(1);
    if (!item) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Item not found.');

    if (item.userId !== user.id && g.hostUserId !== user.id) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only the item owner or group host can remove this item.');
    }

    await this.db.delete(groupOrderItems).where(eq(groupOrderItems.id, itemId));
    return this.getByCode(user, code);
  }

  /**
   * Host-only checkout loader: merges group items into the host's personal cart
   * and returns an authoritative preview_order confirmation_id so the host still
   * explicitly confirms (and re-confirms above ₹2,000) before placing.
   */
  async loadIntoHostCartAndPreview(host: AuthenticatedUser, codeRaw: string) {
    const code = codeRaw.trim().toUpperCase();
    const [g] = await this.db.select().from(groupOrders).where(eq(groupOrders.code, code)).limit(1);
    if (!g) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Group order not found.');
    if (g.hostUserId !== host.id) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only the group order organizer can generate the checkout preview.');
    }

    const items = await this.db
      .select()
      .from(groupOrderItems)
      .where(eq(groupOrderItems.groupOrderId, g.id));
    if (items.length === 0) {
      throw new AppError(400, ERROR_CODES.EMPTY_CART, 'Group order has no items yet.');
    }

    // Validate ALL group items against the host's diet, allergen profile, dish availability,
    // and open-restaurant status BEFORE clearing/modifying the host's personal cart!
    for (const item of items) {
      const [d] = await this.db.select().from(dishes).where(eq(dishes.id, item.dishId)).limit(1);
      if (!d || !d.isAvailable) {
        throw new AppError(409, ERROR_CODES.DISH_UNAVAILABLE, `A dish in this group order is no longer available.`);
      }
      const [r] = await this.db.select().from(restaurants).where(eq(restaurants.id, d.restaurantId)).limit(1);
      if (!r || !r.isOpen) {
        throw new AppError(409, ERROR_CODES.RESTAURANT_CLOSED, `Restaurant "${r?.name ?? d.restaurantId}" is currently closed.`);
      }
      const dietCheck = isDishCompatibleWithDiet(
        { vegType: d.vegType as DishVegType, jainFriendly: d.jainFriendly },
        host.profile.diet
      );
      if (!dietCheck.ok) {
        throw new AppError(422, ERROR_CODES.DIET_VIOLATION, `Cannot load "${d.name}": ${dietCheck.reason}`);
      }
      const allergenCheck = isDishSafeForAllergens(
        { allergens: d.allergens, allergensKnown: d.allergensKnown, name: d.name },
        host.profile.allergens
      );
      if (!allergenCheck.ok) {
        throw new AppError(422, allergenCheck.code ?? ERROR_CODES.ALLERGEN_VIOLATION, `Cannot load "${d.name}": ${allergenCheck.reason}`);
      }
    }

    await this.commerce.clearCart(host);
    for (const item of items) {
      await this.commerce.addToCart(host, {
        dish_id: item.dishId,
        quantity: item.quantity,
        mode: 'add',
        clear_existing: false,
      });
    }

    await this.db.update(groupOrders).set({ status: 'LOCKED' }).where(eq(groupOrders.id, g.id));
    return this.commerce.previewOrder(host, {});
  }
}
