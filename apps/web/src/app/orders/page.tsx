'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Package, RotateCcw, XCircle } from 'lucide-react';
import { apiFetch, API_BASE, getStoredToken } from '@/lib/api';
import type { OrderRecord } from '@/lib/types';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

export default function OrdersPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
      setOrders(data.orders ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadOrders();

    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`${API_BASE}/api/events/orders?token=${encodeURIComponent(token)}`);
    es.addEventListener('order_status', () => {
      void loadOrders();
    });
    return () => es.close();
  }, [user, loadOrders]);

  const cancelOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Orders page' }),
      });
      setMsg(`Order ${orderId} cancelled.`);
      await loadOrders();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to cancel.');
    }
    setTimeout(() => setMsg(null), 4000);
  };

  const reorder = async (o: OrderRecord) => {
    try {
      for (let idx = 0; idx < o.items.length; idx++) {
        await apiFetch('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({
            dishId: o.items[idx].dishId,
            quantity: o.items[idx].quantity,
            clearExisting: idx === 0,
          }),
        });
      }
      setMsg(`Loaded ${o.items.length} item(s) from ${o.restaurantName} into your cart — head to Chat to preview & confirm!`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Reorder failed.');
    }
    setTimeout(() => setMsg(null), 5000);
  };

  return (
    <AppShell>
      <div className="p-5 sm:p-8 max-w-5xl mx-auto w-full space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-1">
              Live SSE Lifecycle Simulator
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight">Your Orders</h1>
          </div>
          {msg && (
            <div className="rounded-xl bg-white border border-cream-300 px-4 py-2 text-xs font-semibold shadow-sm">
              {msg}
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => <div key={n} className="h-44 rounded-3xl bg-cream-200 animate-pulse" />)}
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-3xl bg-white border border-cream-300 p-14 text-center space-y-2">
            <Package className="h-10 w-10 mx-auto text-ink-400" />
            <p className="font-bold text-ink-900">No orders yet</p>
            <p className="text-sm text-ink-500">Order with Genie to watch live PLACED → DELIVERED updates push here.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {orders.map((o) => {
              const stepIdx = STEPS.indexOf(o.status as (typeof STEPS)[number]);
              const isCancelled = o.status === 'CANCELLED';
              const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status);
              return (
                <div
                  key={o.id}
                  className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[11px] text-ink-400">{o.id}</p>
                      <h3 className="text-xl font-extrabold text-ink-900">{o.restaurantName}</h3>
                      <p className="text-xs text-ink-500 inline-flex items-center gap-1.5 mt-0.5">
                        <Clock className="h-3.5 w-3.5" />
                        ETA ~{o.etaMinutes} min · {o.deliveryAddress}, {o.deliveryCity}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                          isCancelled
                            ? 'bg-rose-50 text-rose-700'
                            : o.status === 'DELIVERED'
                              ? 'bg-herb-50 text-herb-700'
                              : 'bg-saffron-50 text-saffron-700'
                        }`}
                      >
                        {isCancelled ? <XCircle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {o.status.replaceAll('_', ' ')}
                      </span>
                      <p className="text-lg font-extrabold text-ink-900 mt-1">₹{o.totalAmount}</p>
                    </div>
                  </div>

                  {/* Lifecycle Stepper */}
                  {!isCancelled && (
                    <div className="grid grid-cols-5 gap-2">
                      {STEPS.map((s, idx) => {
                        const done = idx <= stepIdx;
                        return (
                          <div key={s} className="space-y-1.5">
                            <div
                              className={`h-2 rounded-full transition-all ${
                                done ? 'bg-saffron-600' : 'bg-cream-200'
                              }`}
                            />
                            <p
                              className={`text-[10px] font-bold leading-tight ${
                                done ? 'text-ink-900' : 'text-ink-400'
                              }`}
                            >
                              {s.replaceAll('_', ' ')}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="rounded-2xl bg-cream-50 border border-cream-200 p-3.5 divide-y divide-cream-200">
                    {o.items.map((it) => (
                      <div key={it.dishId} className="py-1.5 flex justify-between text-sm">
                        <span>{it.quantity}× {it.dishName}</span>
                        <span className="font-semibold">₹{it.lineTotal}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-[11px] text-ink-400">
                      Updated {new Date(o.updatedAt).toLocaleTimeString()}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => void reorder(o)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-cream-300 hover:border-ink-900 px-3.5 py-2 text-xs font-bold transition"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reorder
                      </button>
                      {canCancel && (
                        <button
                          onClick={() => void cancelOrder(o.id)}
                          className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3.5 py-2 text-xs font-bold transition"
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
