import { Router, type Response } from "express";
import { z } from "zod";
import { runGenieAgent } from "../agent/genie.js";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";

const router = Router();

const chatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4000),
      })
    )
    .min(1)
    .max(40),
});

/**
 * POST /api/chat
 * Streams Genie agent events over Server-Sent Events (SSE):
 *   event: tool_call   -> { name, args }
 *   event: tool_result -> { name, args, result, isError, durationMs }
 *   event: message     -> { reply, latencyMs, estimatedCostUsd }
 *   event: cart        -> updated cart object
 *   event: done        -> {}
 */
router.post("/chat", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = chatBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid messages payload", details: parsed.error.flatten() });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runGenieAgent(req.user!, parsed.data.messages, {
      onToolCall: (name, args) => sendEvent("tool_call", { name, args }),
      onToolResult: (trace) => sendEvent("tool_result", trace),
      onText: (reply) => sendEvent("text", { text: reply }),
    });

    sendEvent("cart", result.cart);
    sendEvent("done", {
      reply: result.reply,
      toolCalls: result.toolCalls,
      latencyMs: result.latencyMs,
      estimatedCostUsd: result.estimatedCostUsd,
    });
  } catch (err) {
    console.error("Chat error:", err);
    sendEvent("error", {
      error: err instanceof Error ? err.message : "Agent failed to respond",
    });
  } finally {
    res.end();
  }
});

export default router;
