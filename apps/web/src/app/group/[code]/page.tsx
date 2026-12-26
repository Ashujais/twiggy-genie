'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Check, Copy, Plus, Trash2, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';

interface GroupDetail {
  id: string;
  code: string;
  title: string;
  status: string;
  isHost: boolean;
  isMember: boolean;
  restaurant: { id: string; name: string; cuisine: string } | null;
  members: Array<{ userId: string; displayName: string; isHost: boolean }>;
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    addedByName: string;
    isMine: boolean;
  }>;
  pricing: { subtotal: number; taxes: number; deliveryFee: number; totalAmount: number };
}

interface QuickDish {
  id: string;
  name: string;
  restaurantName: string;
  price: number;
  isCompatible: boolean;
}

export default function GroupDetailPage() {
  const { code } = useParams<{ code: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [dishes, setDishes] = useState<QuickDish[]>([]);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ group: GroupDetail }>(`/api/group-orders/${code}`);
      setGroup(data.group);
      if (data.group.restaurant) {
        const menuRes = await apiFetch<{
          dishes: Array<{ id: string; name: string; price: number; is_compatible_with_profile: boolean }>;
        }>(`/api/restaurants/${data.group.restaurant.id}/menu?safeOnly=true`);
        setDishes(
          (menuRes.dishes ?? []).slice(0, 12).map((d) => ({
            id: d.id,
            name: d.name,
            restaurantName: data.group.restaurant!.name,
            price: d.price,
            isCompatible: d.is_compatible_with_profile,
          }))
        );
      } else {
        const dRes = await apiFetch<{ dishes: QuickDish[] }>(`/api/dishes?city=${encodeURIComponent(user?.profile.city ?? 'Bengaluru')}&limit=12`);
        setDishes((dRes.dishes ?? []).filter((d) => d.isCompatible));
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Group not found.');
    }
  }, [code, user?.profile.city]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const join = async () => {
    await apiFetch(`/api/group-orders/${code}/join`, { method: 'POST' });
    await load();
  };

  const addItem = async (dishId: string) => {
    try {
      await apiFetch(`/api/group-orders/${code}/items`, {
        method: 'POST',
        body: JSON.stringify({ dishId, quantity: 1 }),
      });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not add dish.');
    }
  };

  const removeItem = async (itemId: string) => {
    await apiFetch(`/api/group-orders/${code}/items/${itemId}`, { method: 'DELETE' });
    await load();
  };

  const checkout = async () => {
    try {
      await apiFetch(`/api/group-orders/${code}/checkout`, { method: 'POST' });
      router.push('/chat');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Checkout failed.');
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <AppShell>
      <div className="p-5 sm:p-8 max-w-5xl mx-auto w-full space-y-6">
        {!group ? (
          <p className="text-sm text-ink-500">{msg ?? 'Loading group order…'}</p>
        ) : (
          <>
            <div className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-bold text-saffron-600">
                  CODE: {group.code} · {group.status}
                </p>
                <h1 className="text-2xl font-extrabold">{group.title}</h1>
                <p className="text-xs text-ink-500 mt-1 inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  {group.members.map((m) => m.displayName).join(', ')}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void copyLink()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cream-300 px-3.5 py-2 text-xs font-bold hover:bg-cream-200 transition"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-herb-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Link copied' : 'Copy invite link'}
                </button>
                {!group.isMember && (
                  <button
                    onClick={() => void join()}
                    className="rounded-xl bg-saffron-600 text-white px-4 py-2 text-xs font-bold"
                  >
                    Join group
                  </button>
                )}
              </div>
            </div>

            {msg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-700">
                {msg}
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="rounded-3xl bg-white border border-cream-300 p-6 space-y-4">
                <h2 className="text-base font-bold">Combined Cart ({group.items.length})</h2>
                {group.items.length === 0 ? (
                  <p className="text-xs text-ink-500">No items added yet.</p>
                ) : (
                  <div className="space-y-2">
                    {group.items.map((it) => (
                      <div key={it.id} className="rounded-xl bg-cream-50 border border-cream-200 p-3 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold">{it.quantity}× {it.dishName}</p>
                          <p className="text-[11px] text-ink-500">Added by {it.addedByName}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold">₹{it.lineTotal}</span>
                          {(it.isMine || group.isHost) && (
                            <button onClick={() => void removeItem(it.id)} className="text-ink-400 hover:text-rose-600">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="pt-3 border-t border-cream-200 flex justify-between font-extrabold">
                  <span>Total (incl. GST &amp; delivery)</span>
                  <span>₹{group.pricing.totalAmount}</span>
                </div>
                {group.isHost && group.items.length > 0 && (
                  <button
                    onClick={() => void checkout()}
                    className="w-full rounded-xl bg-saffron-600 hover:bg-saffron-700 text-white font-bold text-sm py-3 shadow-glow transition"
                  >
                    Load into cart &amp; confirm in Genie
                  </button>
                )}
              </div>

              <div className="rounded-3xl bg-white border border-cream-300 p-6 space-y-3">
                <h2 className="text-base font-bold">Add safe dishes</h2>
                <div className="space-y-2 max-h-96 overflow-y-auto scrollbar-thin">
                  {dishes.map((d) => (
                    <div key={d.id} className="rounded-xl border border-cream-200 p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{d.name}</p>
                        <p className="text-[11px] text-ink-500">{d.restaurantName} · ₹{d.price}</p>
                      </div>
                      <button
                        disabled={!group.isMember}
                        onClick={() => void addItem(d.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-ink-900 disabled:opacity-40 text-white text-xs font-bold px-2.5 py-1.5"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
