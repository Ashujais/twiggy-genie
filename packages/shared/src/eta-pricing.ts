import crypto from 'node:crypto';
import {
  AVERAGE_DELIVERY_SPEED_KMPH,
  BASE_DELIVERY_FEE_INR,
  DISPATCH_BUFFER_MINUTES,
  FREE_DELIVERY_SUBTOTAL_INR,
  MAX_TRAVEL_MINUTES,
  MIN_TRAVEL_MINUTES,
  TAX_RATE,
} from './constants.js';

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export interface EtaBreakdown {
  distanceKm: number;
  prepMinutes: number;
  travelMinutes: number;
  totalEtaMinutes: number;
  model: string;
}

export function calculateTravelMinutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  speedKmph: number = Number(process.env.AVERAGE_DELIVERY_SPEED_KMPH) || AVERAGE_DELIVERY_SPEED_KMPH,
  dispatchBuffer: number = Number(process.env.DISPATCH_BUFFER_MINUTES) || DISPATCH_BUFFER_MINUTES
): { distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  // Apply a mild 1.25x urban road-routing factor over great-circle distance.
  const roadKm = distanceKm * 1.25;
  const rawMinutes = Math.round((roadKm / Math.max(speedKmph, 5)) * 60 + dispatchBuffer);
  const travelMinutes = Math.max(MIN_TRAVEL_MINUTES, Math.min(MAX_TRAVEL_MINUTES, rawMinutes));
  return { distanceKm, travelMinutes };
}

export function calculateDeliveryEta(
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number,
  prepMinutes: number
): EtaBreakdown {
  const { distanceKm, travelMinutes } = calculateTravelMinutes(
    restaurantLat,
    restaurantLng,
    userLat,
    userLng
  );
  return {
    distanceKm,
    prepMinutes: Math.max(1, Math.round(prepMinutes)),
    travelMinutes,
    totalEtaMinutes: Math.max(1, Math.round(prepMinutes)) + travelMinutes,
    model: 'haversine-1.25x-road-20kmph+4m-dispatch',
  };
}

export interface PricingInputItem {
  dishId: string;
  unitPrice: number;
  quantity: number;
}

export interface PricingBreakdown {
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  currency: 'INR';
}

export function calculateOrderPricing(items: readonly PricingInputItem[]): PricingBreakdown {
  if (items.length === 0) {
    return {
      subtotal: 0,
      taxes: 0,
      deliveryFee: 0,
      discount: 0,
      totalAmount: 0,
      currency: 'INR',
    };
  }

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const deliveryFee = subtotal >= FREE_DELIVERY_SUBTOTAL_INR ? 0 : BASE_DELIVERY_FEE_INR;
  const taxes = Math.round(subtotal * TAX_RATE);
  const discount = subtotal >= 600 ? Math.min(50, Math.round(subtotal * 0.05)) : 0;
  const totalAmount = Math.max(0, subtotal + taxes + deliveryFee - discount);

  return {
    subtotal,
    taxes,
    deliveryFee,
    discount,
    totalAmount,
    currency: 'INR',
  };
}

/**
 * Deterministic SHA-256 fingerprint of the authoritative cart contents.
 * Any add, remove, quantity edit, restaurant change, or unit-price change
 * produces a different hash, immediately invalidating stale confirmations.
 */
export function computeCartFingerprint(
  restaurantId: string,
  items: ReadonlyArray<{ dishId: string; quantity: number; unitPrice: number }>
): string {
  const sorted = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}:${i.unitPrice}`)
    .join('|');
  return crypto.createHash('sha256').update(`${restaurantId}::${sorted}`).digest('hex');
}

/**
 * Deterministic SHA-256 fingerprint of the final pricing & destination tuple.
 */
export function computePricingFingerprint(
  pricing: PricingBreakdown,
  deliveryAddress: string,
  deliveryCity: string
): string {
  const payload = [
    pricing.subtotal,
    pricing.taxes,
    pricing.deliveryFee,
    pricing.discount,
    pricing.totalAmount,
    deliveryCity.trim().toLowerCase(),
    deliveryAddress.trim().toLowerCase(),
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function generateConfirmationId(): string {
  return `conf_${crypto.randomBytes(24).toString('base64url')}`;
}
