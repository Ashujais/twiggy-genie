'use client';

import React from 'react';
import { AlertTriangle, Clock, MapPin, ShieldCheck } from 'lucide-react';
import type { OrderPreviewPayload } from '@/lib/types';

export function OrderPreviewCard({
  preview,
  disabled,
  onConfirm,
  onCancel,
}: {
  preview: OrderPreviewPayload;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const needsSecondHighValue = preview.requiresHighValueApproval && preview.highValueAcknowledgedStep;

  return (
    <div
      className={`mt-3 rounded-2xl border p-4 shadow-card ${
        preview.requiresHighValueApproval
          ? 'border-amber-300 bg-amber-50/70'
          : 'border-saffron-200 bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-saffron-600">
            Order Preview · Confirmation Required
          </p>
          <h4 className="text-base font-bold text-ink-900">{preview.restaurantName}</h4>
        </div>
        <div className="inline-flex items-center gap-1 rounded-full bg-herb-50 border border-herb-500/25 px-2.5 py-0.5 text-[11px] font-semibold text-herb-700">
          <ShieldCheck className="h-3 w-3" />
          Safe & Verified
        </div>
      </div>

      {preview.requiresHighValueApproval && (
        <div className="mb-3 rounded-xl bg-amber-100/90 border border-amber-300 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Above ₹2,000 high-value guardrail</p>
            <p>
              Total is <strong>₹{preview.totalAmount}</strong>. Explicit second confirmation is
              enforced in backend code before placing this order.
            </p>
          </div>
        </div>
      )}

      <div className="divide-y divide-cream-200 border-y border-cream-200 py-1 mb-3">
        {preview.items.map((item) => (
          <div key={item.dishId} className="py-1.5 flex items-center justify-between text-sm">
            <span className="text-ink-800">
              <span className="font-semibold text-ink-900">{item.quantity}×</span> {item.name}
            </span>
            <span className="font-semibold text-ink-900">₹{item.lineTotal}</span>
          </div>
        ))}
      </div>

      <div className="space-y-1 text-xs text-ink-500 mb-3">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>₹{preview.subtotal}</span>
        </div>
        <div className="flex justify-between">
          <span>GST (5%)</span>
          <span>₹{preview.taxes}</span>
        </div>
        <div className="flex justify-between">
          <span>Delivery Fee</span>
          <span>{preview.deliveryFee === 0 ? 'FREE' : `₹${preview.deliveryFee}`}</span>
        </div>
        {preview.discount > 0 && (
          <div className="flex justify-between text-herb-700 font-semibold">
            <span>Discount</span>
            <span>-₹{preview.discount}</span>
          </div>
        )}
        <div className="flex justify-between text-sm font-extrabold text-ink-900 pt-1.5 border-t border-cream-200">
          <span>Final Total</span>
          <span>₹{preview.totalAmount}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-500 mb-3">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5 text-saffron-600" />~{preview.etaMinutes} min ETA
        </span>
        <span className="inline-flex items-center gap-1 truncate">
          <MapPin className="h-3.5 w-3.5 text-saffron-600" />
          {preview.deliveryAddress}, {preview.deliveryCity}
        </span>
      </div>

      <p className="font-mono text-[10px] text-ink-400 mb-3 truncate">
        ID: {preview.confirmationId}
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className="flex-1 rounded-xl bg-saffron-600 hover:bg-saffron-700 disabled:opacity-50 text-white font-bold text-sm py-2.5 px-4 transition shadow-glow"
        >
          {needsSecondHighValue
            ? `Yes, Authorize ₹${preview.totalAmount}`
            : `Yes, Place Order · ₹${preview.totalAmount}`}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="rounded-xl border border-cream-300 bg-white hover:bg-cream-200 text-ink-700 font-semibold text-sm py-2.5 px-4 transition"
        >
          Tweak
        </button>
      </div>
    </div>
  );
}
