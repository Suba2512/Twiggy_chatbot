export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  budget: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  price: number;
  line_total: number;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

export interface CartState {
  restaurant: {
    id: string;
    name: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number | null;
  exceeds_budget: boolean;
  exceeds_high_value_limit?: boolean;
  user_budget: number;
  delivery_address?: string;
}

export interface OrderRecord {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  elapsed_seconds: number;
  next_status_in_seconds: number | null;
  can_cancel: boolean;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  created_at: string;
}

export interface ToolTraceEvent {
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTraceEvent[];
  latencyMs?: number;
  estimatedCostUsd?: number;
}
