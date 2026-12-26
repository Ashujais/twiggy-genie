'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Save, Terminal, Trash2 } from 'lucide-react';
import { apiFetch, API_BASE } from '@/lib/api';
import { ALLERGEN_OPTIONS, CITIES, type UserDiet } from '@/lib/types';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<UserDiet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<{
    favoriteCuisines: string[];
    preferredSpiceLevel: number | null;
    typicalBudget: number | null;
    orderCount: number;
    favoriteRestaurants?: Array<{ id: string; name: string }>;
  } | null>(null);
  const [evalToken, setEvalToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadPrefs = useCallback(async () => {
    try {
      const data = await apiFetch<{ preferences: typeof prefs }>('/api/preferences');
      setPrefs(data.preferences);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setAddress(user.profile.address);
    setCity(user.profile.city);
    setDiet(user.profile.diet);
    setAllergens(user.profile.allergens);
    setBudget(user.profile.defaultBudget);
    void loadPrefs();
  }, [user, loadPrefs]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name,
        address,
        city,
        diet,
        allergens,
        defaultBudget: Number(budget) || 500,
      }),
    });
    await refreshUser();
    setSavedMsg('Profile & backend guardrails updated.');
    setTimeout(() => setSavedMsg(null), 3500);
  };

  const generateTestToken = async () => {
    const res = await fetch(`${API_BASE}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet, allergens, city, budget: Number(budget) || 500 }),
    });
    const data = (await res.json()) as { token?: string };
    if (data.token) setEvalToken(data.token);
  };

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: `${API_BASE}/mcp`,
          headers: {
            Authorization: `Bearer ${evalToken ?? '<PASTE_TOKEN_FROM_POST_API_EVAL_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <AppShell>
      <div className="p-5 sm:p-8 max-w-5xl mx-auto w-full space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-1">
            Safety Profile &amp; Remote MCP
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight">Settings &amp; MCP Integration</h1>
        </div>

        <form onSubmit={saveProfile} className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Profile &amp; Guardrails</h2>
            {savedMsg && <span className="text-xs font-bold text-herb-700">{savedMsg}</span>}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm" />
            </div>
            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">City</label>
              <select value={city} onChange={(e) => setCity(e.target.value)} className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm">
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">Address</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm" />
            </div>
            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">Default budget (₹)</label>
              <input type="number" value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm" />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-ink-700 block mb-1.5">Diet</label>
            <div className="flex flex-wrap gap-2">
              {(['veg', 'jain', 'eggetarian', 'nonveg'] as UserDiet[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className={`rounded-xl px-4 py-2 text-xs font-bold border capitalize ${
                    diet === d ? 'bg-ink-900 text-white border-ink-900' : 'bg-cream-50 border-cream-300 text-ink-700'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-ink-700 block mb-1.5">Allergens strictly blocked</label>
            <div className="flex flex-wrap gap-2">
              {ALLERGEN_OPTIONS.map((a) => {
                const active = allergens.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() =>
                      setAllergens((prev) =>
                        prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]
                      )
                    }
                    className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                      active ? 'bg-rose-600 text-white border-rose-600' : 'bg-white border-cream-300 text-ink-700'
                    }`}
                  >
                    {active ? `✕ ${a.label}` : a.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-saffron-600 hover:bg-saffron-700 text-white font-bold text-sm px-5 py-2.5 shadow-glow"
          >
            <Save className="h-4 w-4" /> Save profile
          </button>
        </form>

        {/* Preference Memory */}
        <div className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-lg font-bold">Learned Preference Memory</h2>
            {prefs && prefs.orderCount > 0 ? (
              <div className="text-xs text-ink-600 space-y-1">
                <p>Orders analyzed: <strong>{prefs.orderCount}</strong></p>
                <p>Favourite cuisines: <strong>{prefs.favoriteCuisines.join(', ') || '—'}</strong></p>
                <p>Typical budget: <strong>{prefs.typicalBudget ? `₹${prefs.typicalBudget}` : '—'}</strong> · Spice level: <strong>{prefs.preferredSpiceLevel ?? '—'}/5</strong></p>
                <p>Favourite kitchens: <strong>{prefs.favoriteRestaurants?.map((r) => r.name).join(', ') || '—'}</strong></p>
              </div>
            ) : (
              <p className="text-xs text-ink-500">No stored preferences yet — preferences are computed strictly from real placed orders.</p>
            )}
          </div>
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/api/preferences', { method: 'DELETE' });
              await loadPrefs();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cream-300 hover:border-rose-300 hover:text-rose-700 px-3.5 py-2 text-xs font-bold"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear memory
          </button>
        </div>

        {/* MCP Integration Hub */}
        <div className="rounded-3xl bg-ink-900 text-cream-50 p-6 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-saffron-400 inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" /> External MCP Clients
              </p>
              <h2 className="text-xl font-extrabold">Connect Claude Desktop, Cursor, or MCP Inspector</h2>
            </div>
            <button
              type="button"
              onClick={() => void generateTestToken()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-saffron-600 hover:bg-saffron-700 text-white text-xs font-bold px-4 py-2.5"
            >
              <KeyRound className="h-3.5 w-3.5" /> Generate fresh MCP token
            </button>
          </div>

          <p className="text-xs text-cream-200/80">
            Endpoint: <code className="font-mono bg-white/10 px-1.5 py-0.5 rounded">{API_BASE}/mcp</code> ·
            Token API: <code className="font-mono bg-white/10 px-1.5 py-0.5 rounded">POST {API_BASE}/api/eval/token</code>
          </p>

          {evalToken && (
            <div className="rounded-xl bg-ink-800 border border-white/10 p-3 flex items-center justify-between gap-2">
              <code className="font-mono text-[11px] text-emerald-300 truncate">{evalToken}</code>
              <button
                onClick={() => void copyText('token', evalToken)}
                className="shrink-0 text-xs font-bold text-cream-100 inline-flex items-center gap-1"
              >
                {copiedKey === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy
              </button>
            </div>
          )}

          <div className="relative">
            <pre className="font-mono text-xs bg-black/40 border border-white/10 rounded-2xl p-4 overflow-x-auto text-cream-100">
              {mcpSnippet}
            </pre>
            <button
              onClick={() => void copyText('cfg', mcpSnippet)}
              className="absolute top-3 right-3 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1"
            >
              {copiedKey === 'cfg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              Copy JSON
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
