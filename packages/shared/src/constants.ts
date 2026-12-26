export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export type City = (typeof CITIES)[number];

/**
 * Deterministic city-center reference coordinates used when a user profile
 * has not supplied a precise delivery lat/lng pin. Matches the dataset's
 * geographic clusters for all 6 Twiggy cities.
 */
export const CITY_COORDINATES: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export const CITY_ALIASES: Record<string, City> = {
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  blr: 'Bengaluru',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  bom: 'Mumbai',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  ncr: 'Delhi',
  hyderabad: 'Hyderabad',
  hyd: 'Hyderabad',
  pune: 'Pune',
  poona: 'Pune',
  chennai: 'Chennai',
  madras: 'Chennai',
};

export const CUISINES = [
  'South Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Desserts',
  'North Indian',
  'Seafood',
] as const;

export const USER_DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type UserDiet = (typeof USER_DIETS)[number];

export const DISH_VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const CANONICAL_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_LIFECYCLE_SEQUENCE: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export const VALID_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
] as const;

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const DEFAULT_BUDGET_INR = 500;
export const DEFAULT_CONFIRMATION_TTL_SECONDS = 600;
export const AVERAGE_DELIVERY_SPEED_KMPH = 20;
export const DISPATCH_BUFFER_MINUTES = 4;
export const MIN_TRAVEL_MINUTES = 5;
export const MAX_TRAVEL_MINUTES = 45;
export const FREE_DELIVERY_SUBTOTAL_INR = 499;
export const BASE_DELIVERY_FEE_INR = 29;
export const TAX_RATE = 0.05; // 5% GST for Indian restaurant food delivery

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RESTAURANT_CLOSED: 'RESTAURANT_CLOSED',
  DISH_UNAVAILABLE: 'DISH_UNAVAILABLE',
  DIET_VIOLATION: 'DIET_VIOLATION',
  ALLERGEN_VIOLATION: 'ALLERGEN_VIOLATION',
  ALLERGEN_METADATA_MISSING: 'ALLERGEN_METADATA_MISSING',
  MULTI_RESTAURANT_CART: 'MULTI_RESTAURANT_CART',
  EMPTY_CART: 'EMPTY_CART',
  CONFIRMATION_MISSING: 'CONFIRMATION_MISSING',
  CONFIRMATION_INVALID: 'CONFIRMATION_INVALID',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CONFIRMATION_ALREADY_USED: 'CONFIRMATION_ALREADY_USED',
  CONFIRMATION_USER_MISMATCH: 'CONFIRMATION_USER_MISMATCH',
  CONFIRMATION_CART_CHANGED: 'CONFIRMATION_CART_CHANGED',
  CONFIRMATION_PRICE_CHANGED: 'CONFIRMATION_PRICE_CHANGED',
  HIGH_VALUE_CONFIRMATION_REQUIRED: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
  INVALID_STATUS_TRANSITION: 'INVALID_STATUS_TRANSITION',
  ORDER_NOT_CANCELLABLE: 'ORDER_NOT_CANCELLABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
