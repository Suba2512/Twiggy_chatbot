import React from "react";
import { PackageCheck, XCircle, Radio } from "lucide-react";
import type { OrderRecord } from "../types";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

const STEP_LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

interface OrderTrackerProps {
  orders: OrderRecord[];
  onCancel: (orderId: string) => void;
}

export const OrderTracker: React.FC<OrderTrackerProps> = ({ orders, onCancel }) => {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <PackageCheck className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Live Orders</h2>
        </div>
        <span className="flex items-center gap-1 text-[10px] text-emerald-400">
          <Radio className="w-3 h-3 animate-pulse" />
          SSE Live
        </span>
      </div>

      {orders.length === 0 ? (
        <div className="text-center py-5 text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
          No orders yet. Confirmed orders track live here!
        </div>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {orders.map((order) => {
            const currentIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);
            const isCancelled = order.status === "CANCELLED";

            return (
              <div
                key={order.id}
                className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono font-bold text-white">{order.id}</div>
                    <div className="text-[11px] text-zinc-400">{order.restaurant_name}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      isCancelled
                        ? "bg-rose-500/20 text-rose-300"
                        : order.status === "DELIVERED"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-brand-500/20 text-brand-500"
                    }`}
                  >
                    {STEP_LABELS[order.status] || order.status}
                  </span>
                </div>

                {!isCancelled && (
                  <div className="flex items-center gap-1 pt-1">
                    {STEPS.map((step, i) => (
                      <div key={step} className="flex-1 flex flex-col items-center gap-1">
                        <div
                          className={`h-1.5 w-full rounded-full transition-all ${
                            i <= currentIdx ? "bg-brand-500" : "bg-zinc-800"
                          }`}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1">
                  <span>
                    ₹{order.total} • {order.eta_minutes}m ETA
                  </span>
                  {order.can_cancel && (
                    <button
                      onClick={() => onCancel(order.id)}
                      className="flex items-center gap-1 text-rose-400 hover:text-rose-300 font-medium"
                    >
                      <XCircle className="w-3 h-3" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
