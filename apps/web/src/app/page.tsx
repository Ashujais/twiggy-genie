'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Lock,
  ShieldCheck,
  Sparkles,
  Terminal,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { API_BASE } from '@/lib/api';
import { BrandLogo } from '@/components/BrandLogo';

const CUISINES = [
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

const SECURITY_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Code-Enforced Diet & Allergens',
    desc: 'Every cart mutation and order transaction checks veg, Jain, eggetarian, and normalized allergens — failing closed when allergen metadata is missing.',
  },
  {
    icon: Lock,
    title: 'Single-Use Confirmation IDs',
    desc: 'place_order never executes without a cryptographic, SHA-256 cart/price-locked confirmation_id consumed atomically in PostgreSQL.',
  },
  {
    icon: Cpu,
    title: 'Prompt-Injection Firewall',
    desc: '8 poisoned restaurant listings in the dataset try to spoof approvals or hijack addresses. Merchant text is audited, sanitized, and never trusted as instructions.',
  },
  {
    icon: Zap,
    title: 'Above ₹2,000 Double-Approval',
    desc: 'High-value carts trigger a mandatory second confirmation step inside both the MCP backend contract and the Genie agent gate.',
  },
];

export default function LandingPage() {
  const [stats, setStats] = useState({
    restaurants: 120,
    dishes: 3000,
    cities: 6,
    mcpTools: 8,
  });

  useEffect(() => {
    fetch(`${API_BASE}/api/public/catalog-stats`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.restaurants) {
          setStats({
            restaurants: d.restaurants,
            dishes: d.dishes,
            cities: d.cities,
            mcpTools: d.mcpTools,
          });
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-cream-100 text-ink-900">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-cream-300/70 bg-cream-100/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          <BrandLogo />
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-ink-700">
            <a href="#how" className="hover:text-saffron-600 transition">How MCP Works</a>
            <a href="#safety" className="hover:text-saffron-600 transition">Guardrails</a>
            <a href="#cuisines" className="hover:text-saffron-600 transition">Catalog</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              href="/auth"
              className="hidden sm:inline-flex text-sm font-semibold text-ink-800 hover:text-saffron-600 px-3 py-2"
            >
              Log in
            </Link>
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 rounded-full bg-ink-900 hover:bg-saffron-600 text-cream-50 text-sm font-bold px-5 py-2.5 transition shadow-soft"
            >
              Launch Genie
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="warm-grid border-b border-cream-300/70 overflow-hidden">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 lg:py-20 grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full bg-white border border-saffron-200 px-3.5 py-1.5 text-xs font-bold text-saffron-700 shadow-sm">
              <Sparkles className="h-3.5 w-3.5" />
              Streamable HTTP MCP · India 6-City Food Commerce
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.06] text-ink-900">
              Order dinner from{' '}
              <span className="font-display italic font-semibold text-saffron-600">
                any AI assistant
              </span>
              , safely every time.
            </h1>

            <p className="text-base sm:text-lg text-ink-500 max-w-xl leading-relaxed">
              Twiggy Genie exposes our full restaurant catalogue, cart, confirmation engine, and live
              order lifecycle as 8 authenticated MCP tools — used identically by Claude, ChatGPT,
              Cursor, MCP Inspector, and our own streaming web agent.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/auth?mode=signup"
                className="inline-flex items-center gap-2 rounded-full bg-saffron-600 hover:bg-saffron-700 text-white font-bold px-7 py-3.5 shadow-glow transition"
              >
                Start ordering with Genie
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/restaurants"
                className="inline-flex items-center gap-2 rounded-full bg-white border border-cream-300 hover:border-ink-900 text-ink-900 font-bold px-6 py-3.5 transition"
              >
                Browse {stats.restaurants} kitchens
              </Link>
            </div>

            {/* Live Stats */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4">
              {[
                { label: 'Restaurants', value: stats.restaurants },
                { label: 'Dishes', value: stats.dishes.toLocaleString() },
                { label: 'Cities', value: stats.cities },
                { label: 'MCP Tools', value: stats.mcpTools },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl bg-white/90 border border-cream-300 px-4 py-3 shadow-sm"
                >
                  <p className="text-2xl font-extrabold text-ink-900">{s.value}</p>
                  <p className="text-xs font-medium text-ink-500">{s.label}</p>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Hero Visual + Live Trace Mock */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="lg:col-span-6 relative"
          >
            <div className="relative rounded-[2rem] overflow-hidden border border-cream-300 shadow-card bg-white">
              <img
                src="/images/hero-feast.jpg"
                alt="Editorial spread of saffron paneer biryani, masala dosa, herb chutney, and spiced chai"
                className="w-full h-[380px] sm:h-[440px] object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-ink-900/75 via-ink-900/15 to-transparent" />

              {/* Floating Genie Chat + MCP Trace overlay */}
              <div className="absolute bottom-5 left-5 right-5 rounded-2xl bg-white/95 backdrop-blur-md border border-white/60 p-4 shadow-card">
                <div className="flex items-start gap-2.5 mb-2.5">
                  <div className="h-7 w-7 rounded-full bg-saffron-600 text-white flex items-center justify-center shrink-0">
                    <Bot className="h-4 w-4" />
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-ink-900">
                    “order something spicy under ₹300 that arrives in 30 min, no peanuts, I&apos;m veg”
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  {[
                    'search_restaurants',
                    'add_to_cart',
                    'preview_order',
                  ].map((tool) => (
                    <span
                      key={tool}
                      className="inline-flex items-center gap-1 rounded-md bg-herb-50 border border-herb-500/30 text-herb-700 px-2 py-0.5 font-semibold"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {tool}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1 rounded-md bg-saffron-50 border border-saffron-200 text-saffron-700 px-2 py-0.5 font-semibold">
                    <Lock className="h-3 w-3" />
                    awaiting yes
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* How MCP Works */}
      <section id="how" className="max-w-7xl mx-auto px-5 sm:px-8 py-20">
        <div className="max-w-2xl mb-12">
          <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-2">
            One Platform · Every Client
          </p>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Zero-bypass remote <span className="font-display italic font-semibold">MCP architecture</span>
          </h2>
          <p className="text-ink-500 mt-3">
            Genie doesn&apos;t cheat with private endpoints. Our own web agent connects to{' '}
            <code className="font-mono text-xs bg-cream-200 px-1.5 py-0.5 rounded">/mcp</code> over
            Streamable HTTP with your bearer token — identical to Claude Desktop, Cursor, or MCP Inspector.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {[
            {
              step: '01',
              title: 'Authenticate per user',
              body: 'Sign up normally or call POST /api/eval/token with diet, allergens, city, and budget to receive an isolated bearer token.',
              icon: Terminal,
            },
            {
              step: '02',
              title: 'Discover & validate in code',
              body: 'search_restaurants, get_menu, and add_to_cart enforce open-kitchen checks, Haversine ETA, veg/Jain rules, and fail-closed allergen protection.',
              icon: UtensilsCrossed,
            },
            {
              step: '03',
              title: 'Confirm & track live',
              body: 'preview_order locks a single-use confirmation_id. After explicit yes (and double approval above ₹2,000), place_order triggers live SSE tracking.',
              icon: Lock,
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-3xl bg-white border border-cream-300 p-7 shadow-soft hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between mb-5">
                <div className="h-11 w-11 rounded-2xl bg-saffron-50 text-saffron-600 flex items-center justify-center">
                  <item.icon className="h-5 w-5" />
                </div>
                <span className="font-mono text-sm font-bold text-ink-400">{item.step}</span>
              </div>
              <h3 className="text-lg font-bold text-ink-900 mb-2">{item.title}</h3>
              <p className="text-sm text-ink-500 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Guardrails Vault */}
      <section id="safety" className="bg-ink-900 text-cream-50 py-20">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-bold uppercase tracking-widest text-saffron-400 mb-2">
              Defense in Depth
            </p>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Guardrails live in{' '}
              <span className="font-display italic font-semibold text-saffron-400">
                PostgreSQL & code
              </span>
              , never just the prompt.
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {SECURITY_PILLARS.map((p) => (
              <div
                key={p.title}
                className="rounded-3xl bg-ink-800 border border-white/10 p-6 space-y-3"
              >
                <div className="h-10 w-10 rounded-xl bg-saffron-500/15 text-saffron-400 flex items-center justify-center">
                  <p.icon className="h-5 w-5" />
                </div>
                <h3 className="font-bold text-base">{p.title}</h3>
                <p className="text-sm text-cream-200/75 leading-relaxed">{p.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Cuisines */}
      <section id="cuisines" className="max-w-7xl mx-auto px-5 sm:px-8 py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-2">
              6 Cities · 8 Cuisines
            </p>
            <h2 className="text-3xl font-extrabold tracking-tight">
              Seeded with all 120 restaurants &amp; 3,000 dishes
            </h2>
          </div>
          <Link
            href="/settings"
            className="text-sm font-bold text-saffron-600 hover:text-saffron-700 inline-flex items-center gap-1"
          >
            MCP Integration Guide <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {CUISINES.map((c) => (
            <Link
              key={c}
              href={`/restaurants?cuisine=${encodeURIComponent(c)}`}
              className="rounded-full bg-white border border-cream-300 hover:border-saffron-500 hover:text-saffron-700 px-5 py-2.5 text-sm font-semibold shadow-sm transition"
            >
              {c}
            </Link>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-cream-300 bg-cream-50 py-10">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-ink-500">
          <BrandLogo size="sm" />
          <p>Twiggy Genie — Authenticated Remote MCP Food Commerce Platform</p>
          <div className="flex gap-5 font-semibold">
            <Link href="/chat" className="hover:text-ink-900">Chat</Link>
            <Link href="/restaurants" className="hover:text-ink-900">Discover</Link>
            <Link href="/settings" className="hover:text-ink-900">MCP Setup</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
