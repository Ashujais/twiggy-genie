import type { UserDiet } from '@twiggy/shared';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  isEvalUser: boolean;
  profile: {
    address: string;
    city: string;
    lat: number;
    lng: number;
    diet: UserDiet;
    allergens: string[];
    defaultBudget: number;
  };
}

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: UserDiet;
  max_price?: number;
  max_total?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  exclude_allergens?: string[];
  only_open?: boolean;
  include_dishes?: boolean;
  limit?: number;
}

export interface GetMenuParams {
  restaurant_id: string;
  include_unavailable?: boolean;
  filter_safe_only?: boolean;
}

export interface AddToCartParams {
  dish_id: string;
  quantity: number;
  mode?: 'add' | 'set' | 'remove';
  clear_existing?: boolean;
}

export interface PreviewOrderParams {
  delivery_address?: string;
}

export interface PlaceOrderParams {
  confirmation_id: string;
  confirm_high_value?: boolean;
  idempotency_key?: string;
}

export interface TrackOrderParams {
  order_id: string;
}

export interface CancelOrderParams {
  order_id: string;
  reason?: string;
}

export interface CommerceOperations {
  searchRestaurants(user: AuthenticatedUser, params: SearchRestaurantsParams): Promise<Record<string, unknown>>;
  getMenu(user: AuthenticatedUser, params: GetMenuParams): Promise<Record<string, unknown>>;
  addToCart(user: AuthenticatedUser, params: AddToCartParams): Promise<Record<string, unknown>>;
  viewCart(user: AuthenticatedUser): Promise<Record<string, unknown>>;
  previewOrder(user: AuthenticatedUser, params: PreviewOrderParams): Promise<Record<string, unknown>>;
  placeOrder(user: AuthenticatedUser, params: PlaceOrderParams): Promise<Record<string, unknown>>;
  trackOrder(user: AuthenticatedUser, params: TrackOrderParams): Promise<Record<string, unknown>>;
  cancelOrder(user: AuthenticatedUser, params: CancelOrderParams): Promise<Record<string, unknown>>;
}

export type BearerAuthenticator = (authorizationHeader: string | undefined) => Promise<AuthenticatedUser>;
