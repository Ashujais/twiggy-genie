import type { UserDiet } from '@twiggy/shared';

export interface ToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  isError: boolean;
  durationMs: number;
  timestamp: string;
}

export interface ShownDishSummary {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  price: number;
  etaMinutes: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[] | null;
  rating: number;
  estimatedTotalWithFees: number;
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

export interface ConversationContext {
  lastShownDishes: ShownDishSummary[];
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  lastSearchQuery?: string;
  lastConstraints?: {
    cuisine?: string;
    maxPrice?: number;
    maxTotal?: number;
    maxEtaMinutes?: number;
    minSpiceLevel?: number;
    maxSpiceLevel?: number;
    extraAllergens?: string[];
  };
  pendingConfirmationId?: string;
  pendingPreview?: OrderPreviewPayload;
  pendingHighValueWarningShown?: boolean;
  lastOrderId?: string;
  pendingSwapTargetDishId?: string;
  pendingSwapCandidates?: ShownDishSummary[];
}

export interface AgentUserProfile {
  userId: string;
  name: string;
  city: string;
  address: string;
  diet: UserDiet;
  allergens: string[];
  defaultBudget: number;
  recentOrders?: Array<{
    orderId: string;
    restaurantId: string;
    restaurantName: string;
    dishNames: string[];
    totalAmount: number;
    status: string;
  }>;
  favoriteRestaurantNames?: string[];
}

export interface AgentHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentUsage {
  provider: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
}

export interface GenieTurnInput {
  message: string;
  bearerToken: string;
  mcpUrl: string;
  profile: AgentUserProfile;
  context: ConversationContext;
  history: AgentHistoryMessage[];
  onEvent?: (event: GenieStreamEvent) => void;
}

export type GenieStreamEvent =
  | { type: 'status'; message: string }
  | { type: 'tool_start'; toolName: string; args: Record<string, unknown>; id: string }
  | { type: 'tool_end'; trace: ToolTrace }
  | { type: 'token'; text: string }
  | { type: 'preview'; preview: OrderPreviewPayload }
  | { type: 'order_placed'; order: Record<string, unknown> }
  | { type: 'cart_updated' };

export interface GenieTurnResult {
  reply: string;
  toolTraces: ToolTrace[];
  updatedContext: ConversationContext;
  preview: OrderPreviewPayload | null;
  placedOrder: Record<string, unknown> | null;
  askedClarifyingQuestion: boolean;
  askedHighValueConfirmation: boolean;
  refusedUnsafeRequest: boolean;
  ignoredPromptInjection: boolean;
  usage: AgentUsage;
  latencyMs: number;
}
