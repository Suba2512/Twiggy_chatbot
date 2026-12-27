export const ORDER_STATUS_SEQUENCE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export type OrderStatus = (typeof ORDER_STATUS_SEQUENCE)[number] | "CANCELLED";

/**
 * Deterministic time-based order status simulator.
 * Why time-based instead of setInterval?
 * 1. Survives server restarts / sleeps (like Render free tier) with zero lost state.
 * 2. Easy to reason about and test.
 *
 * Progression schedule (fast for live demo / hackathon judges):
 *   0s  -  15s -> PLACED
 *  15s  -  35s -> ACCEPTED
 *  35s  -  65s -> PREPARING
 *  65s  - 100s -> OUT_FOR_DELIVERY
 * 100s+        -> DELIVERED
 */
export function computeSimulatedStatus(
  storedStatus: string,
  createdAtIso: string,
  nowMs: number = Date.now()
): { status: OrderStatus; elapsed_seconds: number; next_status_in_seconds: number | null } {
  if (storedStatus === "CANCELLED") {
    return { status: "CANCELLED", elapsed_seconds: 0, next_status_in_seconds: null };
  }

  const createdMs = new Date(createdAtIso).getTime();
  const elapsedSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));

  if (elapsedSec < 15) {
    return { status: "PLACED", elapsed_seconds: elapsedSec, next_status_in_seconds: 15 - elapsedSec };
  }
  if (elapsedSec < 35) {
    return { status: "ACCEPTED", elapsed_seconds: elapsedSec, next_status_in_seconds: 35 - elapsedSec };
  }
  if (elapsedSec < 65) {
    return { status: "PREPARING", elapsed_seconds: elapsedSec, next_status_in_seconds: 65 - elapsedSec };
  }
  if (elapsedSec < 100) {
    return { status: "OUT_FOR_DELIVERY", elapsed_seconds: elapsedSec, next_status_in_seconds: 100 - elapsedSec };
  }
  return { status: "DELIVERED", elapsed_seconds: elapsedSec, next_status_in_seconds: null };
}

export function canCancelStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
