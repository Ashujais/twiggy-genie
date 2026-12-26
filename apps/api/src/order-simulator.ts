import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  createLogger,
  ORDER_LIFECYCLE_SEQUENCE,
  VALID_ORDER_TRANSITIONS,
  type OrderStatus,
} from '@twiggy/shared';
import { orders, orderStatusHistory, type TwiggyDatabase } from '@twiggy/database';
import type { CommerceService } from './commerce-service.js';

const logger = createLogger('order-simulator');

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed with the restaurant.',
  ACCEPTED: 'Your order has been accepted by the restaurant.',
  PREPARING: 'Your food is being freshly prepared in the kitchen.',
  OUT_FOR_DELIVERY: 'Your Twiggy delivery partner has picked up your order and is on the way.',
  DELIVERED: 'Your order has been delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

function getNextStatus(current: OrderStatus): OrderStatus | null {
  const idx = ORDER_LIFECYCLE_SEQUENCE.indexOf(current);
  if (idx === -1 || idx >= ORDER_LIFECYCLE_SEQUENCE.length - 1) return null;
  const next = ORDER_LIFECYCLE_SEQUENCE[idx + 1];
  return VALID_ORDER_TRANSITIONS[current].includes(next) ? next : null;
}

/**
 * Background order-status simulator enforcing valid lifecycle transitions:
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Persists every transition to order_status_history and pushes SSE updates.
 */
export class OrderStatusSimulator {
  private timer: NodeJS.Timeout | null = null;
  private runningTick = false;

  constructor(
    private readonly db: TwiggyDatabase,
    private readonly commerce: CommerceService,
    private readonly intervalMs: number = Number(process.env.ORDER_SIMULATOR_INTERVAL_MS ?? 15000)
  ) {}

  start() {
    if (this.intervalMs <= 0 || this.timer) return;
    logger.info('Order status simulator started', { intervalMs: this.intervalMs });
    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        logger.warn('Order simulator tick failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    if (this.runningTick) return 0;
    this.runningTick = true;
    try {
      const active = await this.db
        .select()
        .from(orders)
        .where(inArray(orders.status, ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY']));

      let advanced = 0;
      const now = Date.now();
      const minStepAgeMs = Math.max(2000, this.intervalMs - 1000);

      for (const ord of active) {
        if (now - ord.updatedAt.getTime() < minStepAgeMs) continue;
        const currentStatus = ord.status as OrderStatus;
        const nextStatus = getNextStatus(currentStatus);
        if (!nextStatus) continue;

        const updated = await this.db.transaction(async (tx) => {
          const rows = await tx
            .update(orders)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(and(eq(orders.id, ord.id), eq(orders.status, currentStatus)))
            .returning();
          if (rows.length === 0) return false;
          await tx.insert(orderStatusHistory).values({
            id: `osh_${crypto.randomBytes(10).toString('hex')}`,
            orderId: ord.id,
            fromStatus: currentStatus,
            toStatus: nextStatus,
            note: STATUS_NOTES[nextStatus],
            actor: 'order-simulator',
          });
          return true;
        });

        if (updated) {
          advanced++;
          this.commerce.emitOrderEvent({
            orderId: ord.id,
            userId: ord.userId,
            fromStatus: currentStatus,
            toStatus: nextStatus,
            note: STATUS_NOTES[nextStatus],
            timestamp: new Date().toISOString(),
          });
        }
      }
      return advanced;
    } finally {
      this.runningTick = false;
    }
  }
}
