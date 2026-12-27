import type { CartState, DietType, OrderRecord, ToolTraceEvent, UserProfile } from "./types";

const TOKEN_KEY = "twiggy_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function login(email: string, password: string) {
  return apiFetch<{ token: string; user: UserProfile }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function signup(payload: {
  email: string;
  password: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  budget: number;
}) {
  return apiFetch<{ token: string; user: UserProfile }>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMe() {
  return apiFetch<{ user: UserProfile }>("/api/auth/me");
}

export async function updateProfile(payload: Partial<UserProfile>) {
  return apiFetch<{ user: UserProfile }>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchCart() {
  return apiFetch<CartState>("/api/cart");
}

export async function updateCartQuantity(dishId: string, quantity: number) {
  return apiFetch<CartState>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  });
}

export async function clearCartApi() {
  return apiFetch<CartState>("/api/cart", { method: "DELETE" });
}

export async function fetchOrders() {
  return apiFetch<{ orders: OrderRecord[] }>("/api/orders");
}

export async function cancelOrderApi(orderId: string) {
  return apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: "POST",
  });
}

export async function previewOrderApi() {
  return apiFetch<{
    confirmation_id: string;
    requires_high_value_confirmation: boolean;
    summary: CartState;
  }>("/api/orders/preview", { method: "POST" });
}

export async function approveHighValueOrderApi(confirmationId: string, expectedTotal: number) {
  return apiFetch<{
    confirmation_id: string;
    approved_total: number;
    high_value_approved_at: string;
  }>("/api/orders/confirm-high-value", {
    method: "POST",
    body: JSON.stringify({ confirmation_id: confirmationId, expected_total: expectedTotal }),
  });
}

export async function placeOrderApi(confirmationId: string) {
  return apiFetch<OrderRecord>("/api/orders", {
    method: "POST",
    body: JSON.stringify({ confirmation_id: confirmationId }),
  });
}

/**
 * Streams Genie chat responses via SSE so the UI shows tool calls live as they run!
 */
export async function streamChat(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  handlers: {
    onToolCall?: (name: string, args: Record<string, unknown>) => void;
    onToolResult?: (trace: ToolTraceEvent) => void;
    onCart?: (cart: CartState) => void;
    onDone?: (payload: {
      reply: string;
      toolCalls: ToolTraceEvent[];
      latencyMs: number;
      estimatedCostUsd: number;
    }) => void;
    onError?: (msg: string) => void;
  }
) {
  const token = getStoredToken();
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ messages }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Chat request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";

    for (const chunk of chunks) {
      const lines = chunk.split("\n");
      let event = "message";
      let dataStr = "";
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (event === "tool_call") handlers.onToolCall?.(data.name, data.args);
        else if (event === "tool_result") handlers.onToolResult?.(data);
        else if (event === "cart") handlers.onCart?.(data);
        else if (event === "done") handlers.onDone?.(data);
        else if (event === "error") handlers.onError?.(data.error || "Unknown error");
      } catch {
        // Ignore malformed SSE chunk
      }
    }
  }
}
