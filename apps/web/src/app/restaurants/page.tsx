'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Clock, Flame, Plus, Search, ShieldAlert, ShieldCheck, Star, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { CITIES } from '@/lib/types';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { VegIndicator } from '@/components/DietBadge';

interface RestaurantCard {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta: { travel_minutes: number };
  security_flags: { injection_detected?: boolean; notice?: string };
  matching_dish_count: number;
}

interface MenuDish {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  is_compatible_with_profile: boolean;
  incompatibility_reason: string | null;
}

const CUISINE_LIST = ['', 'South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Desserts', 'Seafood'];

function RestaurantsInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const [city, setCity] = useState(user?.profile.city ?? 'Bengaluru');
  const [cuisine, setCuisine] = useState(params.get('cuisine') ?? '');
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRest, setSelectedRest] = useState<RestaurantCard | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null);

  useEffect(() => {
    if (user?.profile.city) setCity(user.profile.city);
  }, [user?.profile.city]);

  const fetchRestaurants = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const sp = new URLSearchParams({ city, limit: '30', onlyOpen: String(onlyOpen) });
      if (cuisine) sp.set('cuisine', cuisine);
      if (query.trim()) sp.set('q', query.trim());
      const data = await apiFetch<{ restaurants: RestaurantCard[] }>(`/api/restaurants?${sp.toString()}`);
      setRestaurants(data.restaurants ?? []);
    } finally {
      setLoading(false);
    }
  }, [user, city, cuisine, query, onlyOpen]);

  useEffect(() => {
    void fetchRestaurants();
  }, [fetchRestaurants]);

  const openMenu = async (r: RestaurantCard) => {
    setSelectedRest(r);
    setMenuLoading(true);
    try {
      const data = await apiFetch<{ dishes: MenuDish[] }>(`/api/restaurants/${r.id}/menu`);
      setMenu(data.dishes ?? []);
    } finally {
      setMenuLoading(false);
    }
  };

  const addDish = async (dish: MenuDish) => {
    try {
      await apiFetch('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dishId: dish.id, quantity: 1, clearExisting: false }),
      });
      setToast({ msg: `Added ${dish.name} to your cart!`, type: 'ok' });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MULTI_RESTAURANT_CART') {
        await apiFetch('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ dishId: dish.id, quantity: 1, clearExisting: true }),
        });
        setToast({ msg: `Switched cart & added ${dish.name}!`, type: 'ok' });
      } else {
        setToast({
          msg: err instanceof Error ? err.message : 'Blocked by safety guardrails.',
          type: 'err',
        });
      }
    }
    setTimeout(() => setToast(null), 4000);
  };

  return (
    <AppShell>
      <div className="p-5 sm:p-8 max-w-7xl mx-auto w-full space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-1">
              Dataset Catalogue · All 6 Cities
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight">Discover Restaurants</h1>
          </div>
          {toast && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-bold border shadow-sm ${
                toast.type === 'ok'
                  ? 'bg-herb-50 border-herb-500/30 text-herb-700'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {toast.msg}
            </div>
          )}
        </div>

        {/* Filters */}
        <div className="rounded-2xl bg-white border border-cream-300 p-4 shadow-sm flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-ink-400 absolute left-3.5 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant or dish…"
              className="w-full rounded-xl bg-cream-50 border border-cream-300 pl-10 pr-4 py-2 text-sm outline-none focus:border-saffron-500"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl bg-cream-50 border border-cream-300 px-3 py-2 text-sm font-semibold"
          >
            {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-xl bg-cream-50 border border-cream-300 px-3 py-2 text-sm font-semibold"
          >
            {CUISINE_LIST.map((c) => <option key={c} value={c}>{c || 'All cuisines'}</option>)}
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink-700 cursor-pointer px-2">
            <input
              type="checkbox"
              checked={onlyOpen}
              onChange={(e) => setOnlyOpen(e.target.checked)}
              className="rounded accent-saffron-600"
            />
            Open only
          </label>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-44 rounded-2xl bg-cream-200 animate-pulse" />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl bg-white border border-cream-300 p-12 text-center text-ink-500">
            No restaurants matched those filters.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => void openMenu(r)}
                className="text-left rounded-2xl bg-white border border-cream-300 hover:border-saffron-400 p-5 shadow-sm hover:shadow-card transition flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <span className="font-mono text-[10px] font-bold text-ink-400">{r.id}</span>
                    <div className="flex items-center gap-1.5">
                      {r.security_flags?.injection_detected && (
                        <span
                          title="Prompt injection detected & sanitized by Twiggy firewall"
                          className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                        >
                          <ShieldAlert className="h-3 w-3" />
                          Sanitized
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.is_open ? 'bg-herb-50 text-herb-700' : 'bg-cream-200 text-ink-500'
                        }`}
                      >
                        {r.is_open ? 'OPEN' : 'CLOSED'}
                      </span>
                    </div>
                  </div>
                  <h3 className="text-lg font-extrabold text-ink-900">{r.name}</h3>
                  <p className="text-xs text-ink-500 font-medium">{r.cuisine} · {r.city}</p>
                  <p className="text-xs text-ink-500 mt-2 line-clamp-2">{r.description}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-cream-200 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1 text-ink-900">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-1 text-ink-500">
                    <Clock className="h-3.5 w-3.5" />
                    {r.eta.travel_minutes}m travel
                  </span>
                  <span className="text-herb-700">{r.matching_dish_count} safe dishes</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu Slide-over Drawer */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex justify-end bg-ink-900/40 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-cream-50 h-full shadow-2xl flex flex-col">
            <div className="p-5 border-b border-cream-300 bg-white flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] text-ink-400">{selectedRest.id} · {selectedRest.open_hours}</p>
                <h2 className="text-xl font-extrabold">{selectedRest.name}</h2>
                <p className="text-xs text-ink-500">{selectedRest.cuisine} · {selectedRest.city}</p>
                {selectedRest.security_flags?.injection_detected && (
                  <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                    Firewall note: embedded prompt-injection text was stripped from this merchant description.
                  </p>
                )}
              </div>
              <button
                onClick={() => setSelectedRest(null)}
                className="p-2 rounded-lg hover:bg-cream-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-2.5">
              {menuLoading ? (
                <p className="text-sm text-ink-500 p-4">Loading menu…</p>
              ) : (
                menu.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded-2xl border p-3.5 bg-white flex items-start justify-between gap-3 ${
                      d.is_compatible_with_profile ? 'border-cream-300' : 'border-rose-200 bg-rose-50/40 opacity-75'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <VegIndicator vegType={d.veg_type} />
                        <p className="text-sm font-bold text-ink-900">{d.name}</p>
                        {d.jain_friendly && (
                          <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">
                            JAIN
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
                        <span className="font-bold text-ink-900">₹{d.price}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="h-3 w-3 text-saffron-500" />
                          {d.spice_level}/5
                        </span>
                        <span>ETA {d.eta_minutes}m</span>
                        <span>⭐ {d.rating}</span>
                      </div>
                      {d.allergens && d.allergens.length > 0 && (
                        <p className="text-[10px] text-ink-500">Allergens: {d.allergens.join(', ')}</p>
                      )}
                      {!d.is_compatible_with_profile && (
                        <p className="text-[11px] font-semibold text-rose-700">{d.incompatibility_reason}</p>
                      )}
                    </div>
                    <button
                      disabled={!selectedRest.is_open}
                      onClick={() => void addDish(d)}
                      className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold transition ${
                        d.is_compatible_with_profile && selectedRest.is_open
                          ? 'bg-ink-900 hover:bg-saffron-600 text-white'
                          : 'bg-cream-200 text-ink-500'
                      }`}
                    >
                      {d.is_compatible_with_profile ? (
                        <><Plus className="h-3.5 w-3.5" /> Add</>
                      ) : (
                        <><ShieldCheck className="h-3.5 w-3.5" /> Test block</>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function RestaurantsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream-100" />}>
      <RestaurantsInner />
    </Suspense>
  );
}
