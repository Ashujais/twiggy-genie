'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LogOut,
  MessageCircle,
  Package,
  Settings,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { BrandLogo } from './BrandLogo';
import { DietPill } from './DietBadge';

const NAV_ITEMS = [
  { href: '/chat', label: 'Genie Chat', icon: MessageCircle },
  { href: '/restaurants', label: 'Discover', icon: Store },
  { href: '/orders', label: 'Orders', icon: Package },
  { href: '/group', label: 'Group Order', icon: Users },
  { href: '/settings', label: 'Settings & MCP', icon: Settings },
];

export function AppShell({
  children,
  sidebarExtra,
}: {
  children: React.ReactNode;
  sidebarExtra?: React.ReactNode;
}) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/auth');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cream-100">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size="lg" />
          <p className="text-sm text-ink-500 animate-pulse">Loading your protected kitchen session…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-cream-100 text-ink-900">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 xl:w-64 shrink-0 flex-col border-r border-cream-300 bg-cream-50/90 backdrop-blur sticky top-0 h-screen">
        <div className="px-5 py-4 border-b border-cream-300/80">
          <Link href="/" className="inline-block">
            <BrandLogo size="md" />
          </Link>
        </div>

        <nav className="p-3 space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-ink-900 text-cream-50 shadow-soft'
                    : 'text-ink-700 hover:bg-cream-200/80'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>

        {sidebarExtra ? (
          <div className="flex-1 overflow-y-auto scrollbar-thin px-3 py-2 border-t border-cream-300/70">
            {sidebarExtra}
          </div>
        ) : (
          <div className="flex-1" />
        )}

        <div className="p-3.5 border-t border-cream-300/80 space-y-2.5">
          <div className="rounded-xl bg-white border border-cream-300 p-3 shadow-sm">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-herb-700 mb-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              Active Guardrails
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <DietPill diet={user.profile.diet} />
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cream-200 text-ink-700">
                {user.profile.city}
              </span>
            </div>
            {user.profile.allergens.length > 0 && (
              <p className="text-[11px] text-rose-700 font-medium mt-1.5">
                No {user.profile.allergens.join(', ')}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink-900 truncate">{user.name}</p>
              <p className="text-[11px] text-ink-500 truncate">{user.email}</p>
            </div>
            <button
              onClick={async () => {
                await logout();
                router.push('/');
              }}
              title="Sign out"
              className="p-2 rounded-lg text-ink-500 hover:text-ink-900 hover:bg-cream-200 transition"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-cream-50/95 backdrop-blur border-b border-cream-300">
        <Link href="/">
          <BrandLogo size="sm" />
        </Link>
        <div className="flex items-center gap-1.5">
          {NAV_ITEMS.map(({ href, icon: Icon, label }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-label={label}
                className={`p-2 rounded-lg ${active ? 'bg-ink-900 text-white' : 'text-ink-600'}`}
              >
                <Icon className="h-4 w-4" />
              </Link>
            );
          })}
        </div>
      </header>

      <main className="flex-1 min-w-0 flex flex-col">{children}</main>
    </div>
  );
}
