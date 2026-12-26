'use client';

import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Lock, Search, ShoppingBag, ShieldAlert, XCircle } from 'lucide-react';
import type { ToolTrace } from '@/lib/types';

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: 'search_restaurants',
  get_menu: 'get_menu',
  add_to_cart: 'add_to_cart',
  view_cart: 'view_cart',
  preview_order: 'preview_order',
  place_order: 'place_order',
  track_order: 'track_order',
  cancel_order: 'cancel_order',
};

export function ToolTracePanel({ traces }: { traces: ToolTrace[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!traces || traces.length === 0) return null;

  return (
    <div className="mb-3 space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
        MCP Tool Execution Trace ({traces.length})
      </p>
      <div className="flex flex-col gap-1.5">
        {traces.map((trace) => {
          const open = expandedId === trace.id;
          const isPreview = trace.toolName === 'preview_order' && !trace.isError;
          const Icon = trace.isError
            ? XCircle
            : isPreview
              ? Lock
              : trace.toolName === 'search_restaurants'
                ? Search
                : trace.toolName === 'add_to_cart'
                  ? ShoppingBag
                  : CheckCircle2;

          const errCode = (trace.result?.error as { code?: string } | undefined)?.code;
          const isGuardrailBlock =
            trace.isError &&
            Boolean(errCode && /DIET|ALLERGEN|CLOSED|HIGH_VALUE|CONFIRMATION/.test(errCode));

          return (
            <div
              key={trace.id}
              className={`rounded-xl border text-xs overflow-hidden transition ${
                isGuardrailBlock
                  ? 'border-amber-300 bg-amber-50/70'
                  : trace.isError
                    ? 'border-rose-200 bg-rose-50/70'
                    : isPreview
                      ? 'border-saffron-200 bg-saffron-50/70'
                      : 'border-cream-300 bg-cream-50/90'
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedId(open ? null : trace.id)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isGuardrailBlock ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  ) : (
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        trace.isError
                          ? 'text-rose-600'
                          : isPreview
                            ? 'text-saffron-600'
                            : 'text-herb-600'
                      }`}
                    />
                  )}
                  <span className="font-mono font-semibold text-ink-900 truncate">
                    {TOOL_LABELS[trace.toolName] ?? trace.toolName}
                  </span>
                  <span
                    className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md ${
                      trace.isError
                        ? 'bg-rose-100 text-rose-700'
                        : isPreview
                          ? 'bg-saffron-100 text-saffron-700'
                          : 'bg-herb-50 text-herb-700'
                    }`}
                  >
                    {trace.isError
                      ? errCode ?? 'Blocked'
                      : isPreview
                        ? 'Awaiting approval'
                        : 'Completed'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-ink-400">
                  <span className="font-mono text-[10px]">{trace.durationMs}ms</span>
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </div>
              </button>

              {open && (
                <div className="px-3 pb-3 pt-1 border-t border-cream-300/60 space-y-2 bg-white/70">
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-ink-400 mb-1">
                      Arguments
                    </p>
                    <pre className="font-mono text-[11px] bg-ink-900 text-cream-100 p-2 rounded-lg overflow-x-auto max-h-36">
                      {JSON.stringify(trace.args, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-ink-400 mb-1">
                      Structured Output
                    </p>
                    <pre className="font-mono text-[11px] bg-ink-900 text-emerald-200 p-2 rounded-lg overflow-x-auto max-h-48">
                      {JSON.stringify(trace.result, null, 2).slice(0, 1800)}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
