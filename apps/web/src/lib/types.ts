export type UserDiet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'] as const;
export const ALLERGEN_OPTIONS = [
  { id: 'peanut', label: 'Peanuts' },
  { id: 'tree_nut', label: 'Tree nuts' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'gluten', label: 'Gluten' },
  { id: 'soy', label: 'Soy' },
  { id: 'egg', label: 'Egg' },
  { id: 'shellfish', label: 'Shellfish' },
] as const;

export interface UserProfile {
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: UserDiet;
  allergens: string[];
  defaultBudget: number;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  isEvalUser: boolean;
  profile: UserProfile;
}

export interface CartItem {
  id: string;
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  is_available: boolean;
}

export interface CartState {
  cart_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  item_count: number;
  pricing: {
    subtotal: number;
    taxes: number;
    delivery_fee: number;
    discount: number;
    total_amount: number;
    currency: string;
  };
  eta: {
    distance_km: number;
    prep_minutes: number;
    travel_minutes: number;
    total_eta_minutes: number;
    model: string;
  } | null;
  requires_high_value_approval?: boolean;
}

export interface ToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  isError: boolean;
  durationMs: number;
  timestamp: string;
}

export interface OrderPreviewPayload {
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  deliveryAddress: string;
  deliveryCity: string;
  etaMinutes: number;
  expiresAt: string;
  requiresHighValueApproval: boolean;
  highValueAcknowledgedStep: boolean;
}

export interface OrderRecord {
  id: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  deliveryAddress: string;
  deliveryCity: string;
  etaMinutes: number;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  statusHistory: Array<{
    fromStatus: string | null;
    toStatus: string;
    note: string;
    timestamp: string;
  }>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolTraces?: ToolTrace[];
  preview?: OrderPreviewPayload | null;
  placedOrder?: Record<string, unknown> | null;
  latencyMs?: number;
  createdAt: string;
  usage?: {
    provider: string;
    model: string;
    costUsd: number | null;
  };
}
