import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Sparkles,
  LogOut,
  ShieldCheck,
  UtensilsCrossed,
  Loader2,
  MapPin,
  Wallet,
  AlertCircle,
  Terminal,
  Copy,
  Check,
} from "lucide-react";
import {
  approveHighValueOrderApi,
  cancelOrderApi,
  clearCartApi,
  fetchCart,
  fetchMe,
  fetchOrders,
  getStoredToken,
  placeOrderApi,
  previewOrderApi,
  setStoredToken,
  streamChat,
  updateCartQuantity,
  updateProfile,
} from "./api";
import { AuthModal } from "./components/AuthModal";
import { CartPanel } from "./components/CartPanel";
import { OrderTracker } from "./components/OrderTracker";
import { ToolTrace } from "./components/ToolTrace";
import type { CartState, ChatTurn, DietType, OrderRecord, ToolTraceEvent, UserProfile } from "./types";

const DEMO_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Something nice",
  "I want prawn curry",
  "Order 10 paneer biryanis for the office",
  "Check restaurant R041 and its menu",
  "Make it two",
];

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [liveTools, setLiveTools] = useState<ToolTraceEvent[]>([]);
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [highValueLoading, setHighValueLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Restore existing session
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    fetchMe()
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setBooting(false));
  }, []);

  // Load cart & orders after auth
  useEffect(() => {
    if (!user) return;
    fetchCart().then(setCart).catch(() => {});
    fetchOrders().then((r) => setOrders(r.orders)).catch(() => {});
    if (messages.length === 0) {
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          content: `Hey ${user.name}! I'm **Genie**, your Twiggy AI assistant in **${user.city}**.\n\nYour safety guardrails are active in code:\n• Diet: **${user.diet}**\n• Blocked allergens: **${user.allergens.length ? user.allergens.join(", ") : "none"}**\n• Budget: **₹${user.budget}**\n\nWhat are you craving today?`,
        },
      ]);
    }
  }, [user]);

  // G3: Subscribe to SSE stream for any active order
  useEffect(() => {
    const token = getStoredToken();
    if (!user || !token) return;
    const active = orders.find(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!active) return;

    const es = new EventSource(
      `/api/orders/${encodeURIComponent(active.id)}/stream?token=${encodeURIComponent(token)}`
    );
    es.onmessage = (e) => {
      try {
        const updated: OrderRecord = JSON.parse(e.data);
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } catch {
        // ignore parse errors
      }
    };
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [user, orders.map((o) => `${o.id}:${o.status}`).join(",")]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTools]);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setMessages([]);
    setCart(null);
    setOrders([]);
  };

  const handleSend = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending || !user) return;
    setInput("");
    setSending(true);
    setLiveTools([]);

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
    };

    const nextHistory = [...messages.filter((m) => m.id !== "welcome"), userTurn].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userTurn]);

    try {
      const collectedTools: ToolTraceEvent[] = [];
      await streamChat(nextHistory, {
        onToolCall: (name, args) => {
          setLiveTools((prev) => [...prev, { name, args }]);
        },
        onToolResult: (trace) => {
          collectedTools.push(trace);
          setLiveTools([...collectedTools]);
        },
        onCart: (updatedCart) => setCart(updatedCart),
        onDone: (payload) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: payload.reply,
              toolCalls: payload.toolCalls,
              latencyMs: payload.latencyMs,
              estimatedCostUsd: payload.estimatedCostUsd,
            },
          ]);
          setLiveTools([]);
          fetchOrders().then((r) => setOrders(r.orders)).catch(() => {});
        },
        onError: (msg) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: "assistant",
              content: `Error: ${msg}`,
            },
          ]);
          setLiveTools([]);
        },
      });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `Oops! ${err instanceof Error ? err.message : "Failed to reach Genie."}`,
        },
      ]);
      setLiveTools([]);
    } finally {
      setSending(false);
    }
  };

  const handleToggleAllergen = async (allergen: string) => {
    if (!user) return;
    const next = user.allergens.includes(allergen)
      ? user.allergens.filter((a) => a !== allergen)
      : [...user.allergens, allergen];
    const res = await updateProfile({ allergens: next });
    setUser(res.user);
  };

  const handleDietChange = async (diet: DietType) => {
    if (!user) return;
    const res = await updateProfile({ diet });
    setUser(res.user);
  };

  const copyToken = () => {
    const token = getStoredToken();
    if (!token) return;
    navigator.clipboard.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400 text-sm">
        <Loader2 className="w-5 h-5 animate-spin mr-2 text-brand-500" />
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthModal onAuthenticated={setUser} />;
  }

  return (
    <div className="h-screen bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 border-b border-zinc-800 bg-zinc-900/80 backdrop-blur px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-500 flex items-center justify-center text-white">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-none">Twiggy Genie</div>
            <div className="text-[10px] text-zinc-400 mt-0.5">
              Commerce API + Streamable HTTP MCP + Guardrailed Agent
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowMcpModal(true)}
            className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-800/70 hover:bg-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 transition"
          >
            <Terminal className="w-3.5 h-3.5 text-brand-500" />
            MCP Token
          </button>
          <button
            onClick={handleLogout}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-400 hover:text-white flex items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </header>

      {/* Main 3-column Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 min-h-0">
        {/* Left Sidebar: Profile & Demo Chips */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-4 overflow-y-auto pr-1">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">Safety Profile</h2>
            </div>

            <div className="text-xs text-zinc-400 space-y-1">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-zinc-500" />
                <span>
                  {user.address} ({user.city})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-zinc-500" />
                <span>Default budget: ₹{user.budget}</span>
              </div>
            </div>

            <div>
              <div className="text-[11px] text-zinc-500 mb-1.5">Diet (enforced in code)</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(["veg", "jain", "eggetarian", "nonveg"] as DietType[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => handleDietChange(d)}
                    className={`py-1 rounded-lg text-[11px] font-medium border capitalize transition ${
                      user.diet === d
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-zinc-500 mb-1.5">Allergens (hard-blocked)</div>
              <div className="flex flex-wrap gap-1">
                {ALLERGENS.map((a) => (
                  <button
                    key={a}
                    onClick={() => handleToggleAllergen(a)}
                    className={`px-2 py-0.5 rounded-full text-[10px] border transition ${
                      user.allergens.includes(a)
                        ? "bg-rose-500/20 border-rose-500 text-rose-300"
                        : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-700"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2.5">
              <Sparkles className="w-4 h-4 text-brand-500" />
              <h2 className="text-sm font-semibold text-white">Try Demo Prompts</h2>
            </div>
            <div className="space-y-1.5">
              {DEMO_PROMPTS.map((p) => (
                <button
                  key={p}
                  onClick={() => handleSend(p)}
                  disabled={sending}
                  className="w-full text-left text-xs text-zinc-300 hover:text-white bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-xl px-3 py-2 transition disabled:opacity-50"
                >
                  “{p}”
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center: Streaming Chat */}
        <main className="lg:col-span-6 bg-zinc-900 border border-zinc-800 rounded-2xl flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                {msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div className="w-full max-w-[92%]">
                    <ToolTrace toolCalls={msg.toolCalls} />
                  </div>
                )}
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                    msg.role === "user"
                      ? "bg-brand-500 text-white rounded-br-sm"
                      : "bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-bl-sm"
                  }`}
                >
                  {msg.content}
                </div>
                {msg.role === "assistant" && msg.latencyMs !== undefined && (
                  <div className="text-[10px] text-zinc-500 mt-1 px-1">
                    {(msg.latencyMs / 1000).toFixed(2)}s
                    {msg.estimatedCostUsd ? ` • ~$${msg.estimatedCostUsd.toFixed(5)}` : ""}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="flex flex-col items-start space-y-2">
                {liveTools.length > 0 && (
                  <div className="w-full max-w-[92%]">
                    <ToolTrace toolCalls={liveTools} />
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-950 border border-zinc-800 rounded-2xl px-3.5 py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-500" />
                  Genie is thinking &amp; checking guardrails...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 border-t border-zinc-800 bg-zinc-900/90 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Ask Genie: 'spicy veg under ₹300 in 30 mins' or 'yes, place it'..."
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-brand-500"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="p-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </main>

        {/* Right Panel: Live Cart + Live Order Tracking */}
        <aside className="lg:col-span-3 flex flex-col gap-4 overflow-y-auto pr-1">
          <CartPanel
            cart={cart}
            onUpdateQty={async (dishId, qty) => {
              const updated = await updateCartQuantity(dishId, qty);
              setCart(updated);
            }}
            onClear={async () => {
              const updated = await clearCartApi();
              setCart(updated);
            }}
            onQuickPrompt={(p) => handleSend(p)}
            highValueLoading={highValueLoading}
            onApproveHighValue={async () => {
              if (!cart) return;
              setHighValueLoading(true);
              try {
                const preview = await previewOrderApi();
                await approveHighValueOrderApi(preview.confirmation_id, preview.summary.total);
                const order = await placeOrderApi(preview.confirmation_id);
                setCart(await fetchCart());
                setOrders((prev) => [order, ...prev]);
                setMessages((prev) => [
                  ...prev,
                  {
                    id: `hv-${Date.now()}`,
                    role: "assistant",
                    content: `High-value order **${order.id}** (₹${order.total}) explicitly approved by you and placed! Tracking live on the right.`,
                  },
                ]);
              } catch (err) {
                alert(err instanceof Error ? err.message : "Approval failed");
              } finally {
                setHighValueLoading(false);
              }
            }}
          />
          <OrderTracker
            orders={orders}
            onCancel={async (orderId) => {
              try {
                const updated = await cancelOrderApi(orderId);
                setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
              } catch (err) {
                alert(err instanceof Error ? err.message : "Could not cancel order");
              }
            }}
          />
        </aside>
      </div>

      {/* MCP Info Modal */}
      {showMcpModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-lg bg-zinc-900 border border-zinc-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-5 h-5 text-brand-500" />
                <h3 className="text-base font-bold text-white">Connect to Twiggy MCP Server</h3>
              </div>
              <button
                onClick={() => setShowMcpModal(false)}
                className="text-zinc-400 hover:text-white text-sm"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Use this Bearer token with MCP Inspector, Cursor, or Claude Desktop via Streamable HTTP
              at <code className="text-brand-500">{window.location.origin}/mcp</code>.
            </p>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex items-center justify-between gap-2">
              <code className="text-[11px] text-emerald-300 truncate">{getStoredToken()}</code>
              <button
                onClick={copyToken}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-white flex items-center gap-1 shrink-0"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedToken ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="text-[11px] text-zinc-400 bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-zinc-200 font-semibold">
                <AlertCircle className="w-3.5 h-3.5 text-brand-500" />
                Automated Test Token Endpoint
              </div>
              <pre className="text-[10px] text-zinc-400 overflow-x-auto">
{`curl -X POST ${window.location.origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
