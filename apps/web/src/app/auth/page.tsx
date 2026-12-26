'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Lock, Mail, MapPin, ShieldCheck, User } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { ALLERGEN_OPTIONS, CITIES, type AuthUser, type UserDiet } from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';
import { BrandLogo } from '@/components/BrandLogo';

function AuthFormInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { setSession } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>(
    params.get('mode') === 'signup' ? 'signup' : 'login'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [address, setAddress] = useState('Indiranagar 100 Feet Road');
  const [diet, setDiet] = useState<UserDiet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [defaultBudget, setDefaultBudget] = useState(500);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const toggleAllergen = (id: string) => {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const res = await apiFetch<{ user: AuthUser; accessToken: string }>('/api/auth/signup', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({
            name,
            email,
            password,
            city,
            address,
            diet,
            allergens,
            defaultBudget: Number(defaultBudget) || 500,
          }),
        });
        setSession(res.user, res.accessToken);
      } else {
        const res = await apiFetch<{ user: AuthUser; accessToken: string }>('/api/auth/login', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ email, password }),
        });
        setSession(res.user, res.accessToken);
      }
      router.push('/chat');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-cream-100">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-ink-900 text-cream-50 p-10 flex-col justify-between">
        <img
          src="/images/hero-feast.jpg"
          alt="Twiggy Genie Indian feast"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-ink-900/60 to-ink-900/50" />
        <div className="relative z-10">
          <Link href="/">
            <BrandLogo size="lg" />
          </Link>
        </div>
        <div className="relative z-10 space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-saffron-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Protected Per-User Ordering
          </div>
          <h2 className="text-3xl font-extrabold leading-tight">
            Your diet and allergies follow you into every AI assistant.
          </h2>
          <p className="text-sm text-cream-200/80 leading-relaxed">
            Every cart, confirmation ID, order, and MCP tool invocation is strictly scoped to your
            profile — zero cross-user leakage, zero accidental allergens.
          </p>
        </div>
      </div>

      {/* Form Panel */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg rounded-3xl bg-white border border-cream-300 p-7 sm:p-9 shadow-card">
          <div className="lg:hidden mb-6">
            <Link href="/"><BrandLogo /></Link>
          </div>

          <div className="flex rounded-full bg-cream-200 p-1 mb-6">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); }}
              className={`flex-1 py-2 text-sm font-bold rounded-full transition ${
                mode === 'login' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(null); }}
              className={`flex-1 py-2 text-sm font-bold rounded-full transition ${
                mode === 'signup' ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
              }`}
            >
              Create account
            </button>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-ink-900 mb-1">
            {mode === 'signup' ? 'Set up your food profile' : 'Welcome back to Genie'}
          </h1>
          <p className="text-sm text-ink-500 mb-6">
            {mode === 'signup'
              ? 'We enforce these guardrails inside backend code on every order.'
              : 'Sign in to access your AI assistant, saved cart, and live orders.'}
          </p>

          {error && (
            <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="text-xs font-bold text-ink-700 block mb-1">Full name</label>
                <div className="relative">
                  <User className="h-4 w-4 text-ink-400 absolute left-3.5 top-3" />
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Sharma"
                    className="w-full rounded-xl border border-cream-300 bg-cream-50 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-saffron-500 focus:ring-2 focus:ring-saffron-100"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">Email</label>
              <div className="relative">
                <Mail className="h-4 w-4 text-ink-400 absolute left-3.5 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@example.com"
                  className="w-full rounded-xl border border-cream-300 bg-cream-50 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-saffron-500 focus:ring-2 focus:ring-saffron-100"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-ink-700 block mb-1">Password</label>
              <div className="relative">
                <Lock className="h-4 w-4 text-ink-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  minLength={mode === 'signup' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  className="w-full rounded-xl border border-cream-300 bg-cream-50 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-saffron-500 focus:ring-2 focus:ring-saffron-100"
                />
              </div>
            </div>

            {mode === 'signup' && (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-ink-700 block mb-1">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm outline-none focus:border-saffron-500"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-ink-700 block mb-1">Default budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      max={20000}
                      value={defaultBudget}
                      onChange={(e) => setDefaultBudget(Number(e.target.value))}
                      className="w-full rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2.5 text-sm outline-none focus:border-saffron-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-ink-700 block mb-1">Delivery address</label>
                  <div className="relative">
                    <MapPin className="h-4 w-4 text-ink-400 absolute left-3.5 top-3" />
                    <input
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full rounded-xl border border-cream-300 bg-cream-50 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-saffron-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-ink-700 block mb-1.5">Dietary preference</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['veg', 'jain', 'eggetarian', 'nonveg'] as UserDiet[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDiet(d)}
                        className={`rounded-xl py-2 text-xs font-bold border capitalize transition ${
                          diet === d
                            ? 'bg-ink-900 text-white border-ink-900'
                            : 'bg-cream-50 text-ink-700 border-cream-300 hover:border-ink-700'
                        }`}
                      >
                        {d === 'nonveg' ? 'Non-Veg' : d === 'eggetarian' ? 'Egg' : d}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-ink-700 block mb-1.5">
                    Allergens to strictly block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGEN_OPTIONS.map((a) => {
                      const active = allergens.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => toggleAllergen(a.id)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                            active
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white text-ink-700 border-cream-300 hover:border-rose-400'
                          }`}
                        >
                          {active ? `✕ ${a.label}` : a.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-saffron-600 hover:bg-saffron-700 disabled:opacity-50 text-white font-bold py-3 text-sm shadow-glow transition"
            >
              {submitting
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create protected account'
                  : 'Sign in to Twiggy Genie'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream-100" />}>
      <AuthFormInner />
    </Suspense>
  );
}
