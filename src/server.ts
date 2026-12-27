import cors from "cors";
import express from "express";
import fs from "fs";
import path from "path";
import { CONFIG } from "./config.js";
import { seedDatabase } from "./db/seed.js";
import { handleMcpRequest } from "./mcp/server.js";
import authRoutes from "./routes/auth.js";
import chatRoutes from "./routes/chat.js";
import commerceRoutes from "./routes/commerce.js";

async function startServer() {
  // 1. Ensure DB schema exists and dataset (120 restaurants, 3,000 dishes) is seeded
  const seedResult = await seedDatabase();
  if (seedResult.skipped) {
    console.log(
      `[DB] Ready (${seedResult.restaurantsCount} restaurants, ${seedResult.dishesCount} dishes)`
    );
  } else {
    console.log(
      `[DB] Seeded fresh dataset (${seedResult.restaurantsCount} restaurants, ${seedResult.dishesCount} dishes)`
    );
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  // 2. Health check (used by Render & judges)
  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "twiggy-genie",
      mcp_endpoint: "/mcp",
      eval_token_endpoint: "/api/eval/token",
      timestamp: new Date().toISOString(),
    });
  });

  // 3. Remote MCP Server (Streamable HTTP, per-user Bearer auth)
  app.post("/mcp", handleMcpRequest);
  app.get("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Use POST /mcp with a valid Authorization: Bearer <token> header (stateless Streamable HTTP).",
      },
      id: null,
    });
  });
  app.delete("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Stateless MCP server does not hold persistent sessions." },
      id: null,
    });
  });

  // 4. Commerce REST API, Auth & Genie Chat
  app.use("/api", authRoutes);
  app.use("/api", commerceRoutes);
  app.use("/api", chatRoutes);

  // 5. Serve compiled React frontend (web/dist) in production
  const webDistDir = path.resolve(process.cwd(), "web", "dist");
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  } else {
    app.get("/", (_req, res) => {
      res.json({
        name: "Twiggy Genie API & MCP Server",
        status: "running",
        hint: "Run `npm run build` to build the Genie web UI.",
        endpoints: {
          health: "/health",
          eval_token: "POST /api/eval/token",
          mcp: "POST /mcp (Bearer token required)",
          chat: "POST /api/chat (Bearer token required)",
        },
      });
    });
  }

  app.listen(CONFIG.port, () => {
    console.log(`[Twiggy] Server running on http://localhost:${CONFIG.port}`);
    console.log(`[Twiggy] MCP endpoint: http://localhost:${CONFIG.port}/mcp`);
  });
}

startServer().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
