import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import { getUserFromBearerHeader, type UserProfile } from "../lib/auth.js";
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "../services/commerce.js";

function toMcpSuccess(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toMcpError(err: unknown) {
  const message = err instanceof Error ? err.message : "Tool execution failed";
  const code = err instanceof CommerceError ? err.code : "TOOL_ERROR";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: message, code }, null, 2),
      },
    ],
  };
}

/**
 * Builds an authenticated McpServer instance scoped strictly to ONE user.
 * Every single tool receives `user` from closure — so the LLM can NEVER pass another user's ID
 * or impersonate another account.
 */
export function createUserMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search restaurants in a city with filters (cuisine, rating, max price, max ETA minutes, veg/jain only, spice level, open only). Automatically filters out dishes that violate the user's diet or allergens and computes ETA = prep_minutes + distance travel time.",
      inputSchema: {
        query: z.string().optional().describe("Dish name, cuisine, or restaurant name keyword"),
        city: z.string().optional().describe("City name (defaults to user profile city)"),
        cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Biryani, Chinese"),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
        max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
        max_eta_minutes: z.number().positive().optional().describe("Maximum delivery ETA in minutes"),
        veg_only: z.boolean().optional().describe("Only include restaurants with veg dishes"),
        jain_only: z.boolean().optional().describe("Only include restaurants with Jain-friendly dishes"),
        min_spice: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1-5)"),
        max_spice: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1-5)"),
        open_only: z.boolean().optional().describe("Only return currently open restaurants"),
        limit: z.number().int().min(1).max(30).optional().describe("Max results (default 10)"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await searchRestaurants(user, args));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Fetch a restaurant's menu by restaurant_id (e.g. R001). Returns sanitized restaurant metadata and every dish annotated with ETA, allergens, veg_type, jain_friendly, spice_level, and safe_for_user flag.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Restaurant ID, e.g. R001"),
        only_safe: z
          .boolean()
          .optional()
          .describe("If true, returns only dishes safe for the user's diet and allergens"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await getMenu(user, args.restaurant_id, Boolean(args.only_safe)));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      title: "Add Dish to Cart",
      description:
        "Add a dish to the authenticated user's cart. Enforces code-level guardrails: rejects closed restaurants, diet violations (veg/jain/eggetarian), and allergen conflicts.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Dish ID, e.g. D0001"),
        quantity: z.number().int().min(1).max(50).optional().describe("Quantity to add (default 1)"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await addToCart(user, args.dish_id, args.quantity ?? 1));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description:
        "View all items in the authenticated user's cart with subtotal, delivery fee, total, ETA, and budget check.",
      inputSchema: {},
    },
    async () => {
      try {
        return toMcpSuccess(await viewCart(user));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Generate a binding order preview and a single-use, expiring confirmation_id required before calling place_order. Flags high-value orders (> ₹2,000) and budget warnings.",
      inputSchema: {},
    },
    async () => {
      try {
        return toMcpSuccess(await previewOrder(user));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place the order using a valid, unexpired confirmation_id returned by preview_order. Fails if confirmation_id is missing, invalid, expired, already used, or if the cart changed after preview. For orders above ₹2,000, the server REQUIRES prior user approval recorded via POST /api/orders/confirm-high-value (the LLM cannot self-approve).",
      inputSchema: {
        confirmation_id: z.string().min(1).describe("confirmation_id returned by preview_order"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await placeOrder(user, args.confirmation_id));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Track the live status of an order belonging to the authenticated user (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED).",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID, e.g. ORD-A1B2C3D4"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await trackOrder(user, args.order_id));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order belonging to the authenticated user if it is still in PLACED or ACCEPTED state.",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID to cancel"),
      },
    },
    async (args) => {
      try {
        return toMcpSuccess(await cancelOrder(user, args.order_id));
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  return server;
}

/**
 * Express handler for stateless Streamable HTTP MCP endpoint at POST /mcp.
 * Stateless mode means every request carries its Bearer token and gets a fresh
 * user-scoped McpServer — perfect for multi-tenant isolation & cloud deployment.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const user = await getUserFromBearerHeader(req.headers.authorization);
  if (!user) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Unauthorized: valid Bearer token required. Obtain one from /api/auth/login or POST /api/eval/token.",
      },
      id: null,
    });
    return;
  }

  const server = createUserMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // Stateless mode for reliability & multi-user isolation
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP request error:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error" },
        id: null,
      });
    }
  }
}
