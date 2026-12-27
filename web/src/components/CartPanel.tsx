import React from "react";
import { ShoppingBag, Trash2, Plus, Minus, Clock, AlertTriangle } from "lucide-react";
import type { CartState } from "../types";

interface CartPanelProps {
  cart: CartState | null;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onQuickPrompt: (prompt: string) => void;
  onApproveHighValue?: () => void;
  highValueLoading?: boolean;
}

export const CartPanel: React.FC<CartPanelProps> = ({
  cart,
  onUpdateQty,
  onClear,
  onQuickPrompt,
  onApproveHighValue,
  highValueLoading,
}) => {
  const isEmpty = !cart || cart.items.length === 0;

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-brand-500" />
          <h2 className="text-sm font-semibold text-white">Live Cart</h2>
          {!isEmpty && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-brand-500/20 text-brand-500 rounded-full">
              {cart.item_count}
            </span>
          )}
        </div>
        {!isEmpty && (
          <button
            onClick={onClear}
            className="text-xs text-zinc-500 hover:text-rose-400 flex items-center gap-1 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      {isEmpty ? (
        <div className="text-center py-6 text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
          Your cart is empty. Ask Genie to add safe dishes for you!
        </div>
      ) : (
        <>
          {cart.restaurant && (
            <div className="mb-3 pb-2 border-b border-zinc-800">
              <div className="text-xs font-semibold text-zinc-200">{cart.restaurant.name}</div>
              <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-400">
                {cart.eta_minutes !== null && (
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-400" />
                    {cart.eta_minutes} min ETA
                  </span>
                )}
                <span className="text-emerald-400">• Open</span>
              </div>
            </div>
          )}

          <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
            {cart.items.map((item) => (
              <div
                key={item.dish_id}
                className="flex items-center justify-between gap-2 bg-zinc-950/60 border border-zinc-800/80 rounded-xl px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        item.veg_type === "veg"
                          ? "bg-emerald-500"
                          : item.veg_type === "egg"
                            ? "bg-amber-400"
                            : "bg-rose-500"
                      }`}
                    />
                    <span className="text-xs font-medium text-zinc-100 truncate">{item.name}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">
                    ₹{item.price} × {item.quantity} = ₹{item.line_total}
                    {item.jain_friendly && (
                      <span className="ml-1.5 text-emerald-400">• Jain</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                    className="w-6 h-6 rounded-lg bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-200"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-medium text-white">
                    {item.quantity}
                  </span>
                  <button
                    onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                    className="w-6 h-6 rounded-lg bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-200"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 pt-3 border-t border-zinc-800 space-y-1 text-xs">
            <div className="flex justify-between text-zinc-400">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Delivery fee</span>
              <span>{cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-white pt-1">
              <span>Total</span>
              <span>₹{cart.total}</span>
            </div>
          </div>

          {cart.exceeds_high_value_limit && (
            <div className="mt-2.5 space-y-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Total ₹{cart.total} is above ₹2,000. Genie cannot self-approve this order —
                  click below to explicitly approve and place it.
                </span>
              </div>
              {onApproveHighValue && (
                <button
                  onClick={onApproveHighValue}
                  disabled={highValueLoading}
                  className="w-full py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-bold text-[11px] transition"
                >
                  {highValueLoading ? "Approving..." : `Explicitly Approve & Place ₹${cart.total}`}
                </button>
              )}
            </div>
          )}

          {!cart.exceeds_high_value_limit && cart.exceeds_budget && (
            <div className="mt-2.5 flex items-start gap-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Exceeds your ₹{cart.user_budget} budget.</span>
            </div>
          )}

          <button
            onClick={() => onQuickPrompt("Preview my order so I can confirm it")}
            className="mt-3 w-full py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold transition"
          >
            Preview Order &amp; Confirm
          </button>
        </>
      )}
    </div>
  );
};
