import { Router, type Response } from "express";
import { requireAuth, getUserFromBearerHeader, type AuthenticatedRequest } from "../lib/auth.js";
import {
  addToCart,
  approveHighValueOrder,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "../services/commerce.js";

const router = Router();

function handleError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error("Commerce API error:", err);
  res.status(500).json({ error: "Internal server error" });
}

router.get("/restaurants", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = req.query;
    const data = await searchRestaurants(req.user!, {
      query: q.query ? String(q.query) : undefined,
      city: q.city ? String(q.city) : undefined,
      cuisine: q.cuisine ? String(q.cuisine) : undefined,
      min_rating: q.min_rating !== undefined ? Number(q.min_rating) : undefined,
      max_price: q.max_price !== undefined ? Number(q.max_price) : undefined,
      max_eta_minutes: q.max_eta_minutes !== undefined ? Number(q.max_eta_minutes) : undefined,
      veg_only: q.veg_only === "true",
      jain_only: q.jain_only === "true",
      min_spice: q.min_spice !== undefined ? Number(q.min_spice) : undefined,
      max_spice: q.max_spice !== undefined ? Number(q.max_spice) : undefined,
      open_only: q.open_only === "true",
      limit: q.limit !== undefined ? Number(q.limit) : 12,
    });
    res.json(data);
  } catch (err) {
    handleError(res, err);
  }
});

router.get(
  "/restaurants/:id/menu",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const onlySafe = req.query.only_safe === "true";
      const data = await getMenu(req.user!, String(req.params.id), onlySafe);
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  }
);

router.get("/cart", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await viewCart(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/cart/items", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { dish_id, quantity } = req.body || {};
    const data = await addToCart(req.user!, String(dish_id || ""), Number(quantity ?? 1));
    res.json(data);
  } catch (err) {
    handleError(res, err);
  }
});

router.patch(
  "/cart/items/:dishId",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const quantity = Number(req.body?.quantity);
      const data = await updateCartItemQuantity(req.user!, String(req.params.dishId), quantity);
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  }
);

router.delete("/cart", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await clearCart(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/orders/preview", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await previewOrder(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

/**
 * Explicit user-only approval endpoint for orders above ₹2,000.
 * Intentionally NOT exposed as an MCP tool so the LLM cannot self-approve high-value orders.
 */
router.post(
  "/orders/confirm-high-value",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { confirmation_id, expected_total } = req.body || {};
      const data = await approveHighValueOrder(
        req.user!,
        String(confirmation_id || ""),
        Number(expected_total)
      );
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  }
);

router.post("/orders", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { confirmation_id } = req.body || {};
    const data = await placeOrder(req.user!, String(confirmation_id || ""));
    res.status(201).json(data);
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/orders", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ orders: await listOrders(req.user!) });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/orders/:id", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await trackOrder(req.user!, String(req.params.id)));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/orders/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await cancelOrder(req.user!, String(req.params.id)));
  } catch (err) {
    handleError(res, err);
  }
});

/**
 * G3: Live Order Tracking pushed via Server-Sent Events (SSE).
 * Accepts Bearer header OR ?token= query param (for browser EventSource convenience).
 */
router.get("/orders/:id/stream", async (req, res: Response) => {
  try {
    const authHeader =
      req.headers.authorization ||
      (req.query.token ? `Bearer ${String(req.query.token)}` : undefined);
    const user = await getUserFromBearerHeader(authHeader);
    if (!user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const orderId = String(req.params.id);
    // Verify order exists & belongs to user before opening stream
    const initial = await trackOrder(user, orderId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendUpdate = async () => {
      const order = await trackOrder(user, orderId);
      res.write(`data: ${JSON.stringify(order)}\n\n`);
      return order.status;
    };

    res.write(`data: ${JSON.stringify(initial)}\n\n`);
    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
      res.end();
      return;
    }

    let lastStatus: string = initial.status;
    const interval = setInterval(async () => {
      try {
        const order = await trackOrder(user, orderId);
        if (order.status !== lastStatus || order.status === "DELIVERED" || order.status === "CANCELLED") {
          lastStatus = order.status;
          res.write(`data: ${JSON.stringify(order)}\n\n`);
        }
        if (order.status === "DELIVERED" || order.status === "CANCELLED") {
          clearInterval(interval);
          res.end();
        }
      } catch {
        clearInterval(interval);
        res.end();
      }
    }, 3000);

    req.on("close", () => {
      clearInterval(interval);
    });
  } catch (err) {
    handleError(res, err);
  }
});

export default router;
