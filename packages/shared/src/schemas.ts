import { z } from 'zod';
import { ORDER_STATUSES, USER_DIETS } from './constants.js';

export const userDietSchema = z.enum(USER_DIETS);
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const evalTokenRequestSchema = z.object({
  diet: userDietSchema,
  allergens: z.array(z.string().trim().min(1).max(64)).max(30).optional().default([]),
  city: z.string().trim().min(1).max(64).optional().default('Bengaluru'),
  budget: z.number().finite().positive().max(100000).optional().default(500),
  address: z.string().trim().min(1).max(300).optional(),
});

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(180).toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  address: z.string().trim().min(3).max(300).optional().default('Indiranagar 100 Feet Road'),
  city: z.string().trim().min(2).max(64).optional().default('Bengaluru'),
  diet: userDietSchema.optional().default('veg'),
  allergens: z.array(z.string().trim().min(1).max(64)).max(30).optional().default([]),
  defaultBudget: z.number().finite().positive().max(100000).optional().default(500),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(180).toLowerCase(),
  password: z.string().min(1).max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).max(1000).optional(),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  address: z.string().trim().min(3).max(300).optional(),
  city: z.string().trim().min(2).max(64).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: userDietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
  defaultBudget: z.number().finite().positive().max(100000).optional(),
});

export const searchRestaurantsInputSchema = z.object({
  query: z.string().trim().max(120).optional().describe('Keyword matching restaurant name, cuisine, or dish name'),
  city: z.string().trim().max(64).optional().describe('Filter by city (defaults to user profile city)'),
  cuisine: z.string().trim().max(64).optional().describe('Filter by cuisine (e.g. South Indian, Biryani, Chinese, Desserts)'),
  diet: userDietSchema.optional().describe('Optional stricter diet filter (cannot relax the user profile diet)'),
  max_price: z.number().finite().positive().max(100000).optional().describe('Maximum price per dish in INR'),
  max_total: z.number().finite().positive().max(100000).optional().describe('Maximum estimated single-dish total including taxes and delivery in INR'),
  min_rating: z.number().finite().min(0).max(5).optional().describe('Minimum restaurant or dish rating'),
  max_eta_minutes: z.number().int().positive().max(180).optional().describe('Maximum total delivery ETA in minutes (prep + travel)'),
  min_spice_level: z.number().int().min(0).max(5).optional().describe('Minimum dish spice level (0=sweet/none, 5=extra spicy)'),
  max_spice_level: z.number().int().min(0).max(5).optional().describe('Maximum dish spice level (0=sweet/none, 5=extra spicy)'),
  exclude_allergens: z.array(z.string().trim().min(1).max(64)).max(20).optional().describe('Additional allergens to exclude on top of the user profile'),
  only_open: z.boolean().optional().default(true).describe('Only return currently open restaurants'),
  include_dishes: z.boolean().optional().default(true).describe('Include top matching safe dishes per restaurant'),
  limit: z.number().int().min(1).max(30).optional().default(8).describe('Maximum restaurants to return'),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().trim().min(1).max(32).describe('Restaurant ID (e.g. R001)'),
  include_unavailable: z.boolean().optional().default(false).describe('Whether to include unavailable dishes'),
  filter_safe_only: z.boolean().optional().default(false).describe('If true, omit dishes that conflict with user diet/allergens'),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().trim().min(1).max(32).describe('Dish ID (e.g. D0001)'),
  quantity: z.number().int().min(1).max(50).describe('Quantity to add or set (1 to 50)'),
  mode: z
    .enum(['add', 'set', 'remove'])
    .optional()
    .default('add')
    .describe('"add" increments quantity (default), "set" sets exact quantity, "remove" removes the dish'),
  clear_existing: z
    .boolean()
    .optional()
    .default(false)
    .describe('If true, clear the cart before adding when switching restaurants'),
});

export const viewCartInputSchema = z.object({});

export const previewOrderInputSchema = z.object({
  delivery_address: z.string().trim().min(3).max(300).optional().describe('Optional override delivery address'),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().trim().min(8).max(160).describe('Single-use confirmation ID returned by preview_order'),
  confirm_high_value: z
    .boolean()
    .optional()
    .default(false)
    .describe('Must be true ONLY after the user explicitly re-confirms an order above ₹2,000'),
  idempotency_key: z.string().trim().min(4).max(128).optional().describe('Optional idempotency key to prevent duplicates'),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().trim().min(1).max(64).describe('Order ID to track'),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().trim().min(1).max(64).describe('Order ID to cancel'),
  reason: z.string().trim().max(240).optional().describe('Optional cancellation reason'),
});

export const restAddCartItemSchema = z.object({
  dishId: z.string().trim().min(1).max(32),
  quantity: z.number().int().min(1).max(50),
  clearExisting: z.boolean().optional().default(false),
});

export const restUpdateCartItemSchema = z.object({
  quantity: z.number().int().min(1).max(50),
});

export const restPlaceOrderSchema = z.object({
  confirmationId: z.string().trim().min(8).max(160),
  confirmHighValue: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

export const restCancelOrderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

export const chatRequestSchema = z.object({
  conversationId: z.string().trim().max(64).optional(),
  message: z.string().trim().min(1).max(2000),
});

export const createGroupOrderSchema = z.object({
  title: z.string().trim().min(2).max(100),
  restaurantId: z.string().trim().min(1).max(32).optional(),
});

export const addGroupOrderItemSchema = z.object({
  dishId: z.string().trim().min(1).max(32),
  quantity: z.number().int().min(1).max(20),
});
