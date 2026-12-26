'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Plus, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';

interface GroupSummary {
  id: string;
  code: string;
  title: string;
  status: string;
  members: Array<{ displayName: string }>;
  pricing: { totalAmount: number };
}

export default function GroupOrdersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [title, setTitle] = useState('Friday Team Lunch');
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ groupOrders: GroupSummary[] }>('/api/group-orders');
      setGroups(data.groupOrders ?? []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const data = await apiFetch<{ group: GroupSummary }>('/api/group-orders', {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
      router.push(`/group/${data.group.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group order.');
    }
  };

  const joinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    router.push(`/group/${joinCode.trim().toUpperCase()}`);
  };

  return (
    <AppShell>
      <div className="p-5 sm:p-8 max-w-5xl mx-auto w-full space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-saffron-600 mb-1">
            Shared Cart Link · Bonus Feature
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight">Group Orders</h1>
          <p className="text-sm text-ink-500 mt-1">
            Create a shared link so friends add dishes (validated against each person&apos;s own diet &amp; allergens), then the host reviews and confirms.
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-5">
          <form onSubmit={createGroup} className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft space-y-4">
            <h2 className="text-lg font-bold">Start a group order</h2>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Team Biryani Night"
              className="w-full rounded-xl border border-cream-300 bg-cream-50 px-4 py-2.5 text-sm outline-none focus:border-saffron-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-saffron-600 hover:bg-saffron-700 text-white font-bold text-sm px-5 py-2.5 shadow-glow transition"
            >
              <Plus className="h-4 w-4" /> Create &amp; get share link
            </button>
          </form>

          <form onSubmit={joinGroup} className="rounded-3xl bg-white border border-cream-300 p-6 shadow-soft space-y-4">
            <h2 className="text-lg font-bold">Join with code</h2>
            <input
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. A1B2C3D4"
              className="w-full rounded-xl border border-cream-300 bg-cream-50 px-4 py-2.5 text-sm font-mono uppercase outline-none focus:border-saffron-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-ink-900 hover:bg-ink-800 text-white font-bold text-sm px-5 py-2.5 transition"
            >
              Open group cart <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink-400">Your groups</h2>
          {groups.length === 0 ? (
            <div className="rounded-2xl bg-white border border-cream-300 p-8 text-center text-sm text-ink-500">
              No group orders yet.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {groups.map((g) => (
                <Link
                  key={g.id}
                  href={`/group/${g.code}`}
                  className="rounded-2xl bg-white border border-cream-300 hover:border-saffron-400 p-5 shadow-sm transition flex items-center justify-between"
                >
                  <div>
                    <p className="font-mono text-xs text-saffron-600 font-bold">{g.code}</p>
                    <p className="font-extrabold text-ink-900">{g.title}</p>
                    <p className="text-xs text-ink-500 inline-flex items-center gap-1 mt-1">
                      <Users className="h-3.5 w-3.5" /> {g.members.length} members · ₹{g.pricing.totalAmount}
                    </p>
                  </div>
                  <span className="text-xs font-bold bg-cream-200 px-2.5 py-1 rounded-full">{g.status}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
