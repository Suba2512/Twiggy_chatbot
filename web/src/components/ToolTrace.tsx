import React, { useState } from "react";
import { ChevronDown, ChevronRight, Wrench, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { ToolTraceEvent } from "../types";

interface ToolTraceProps {
  toolCalls: ToolTraceEvent[];
}

export const ToolTrace: React.FC<ToolTraceProps> = ({ toolCalls }) => {
  const [open, setOpen] = useState(false);

  if (!toolCalls || toolCalls.length === 0) return null;

  const hasErrors = toolCalls.some((t) => t.isError);

  return (
    <div className="mb-2 rounded-xl border border-zinc-800 bg-zinc-950/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-zinc-400 hover:text-zinc-200 transition"
      >
        <div className="flex items-center gap-2">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <Wrench className="w-3.5 h-3.5 text-brand-500" />
          <span className="font-medium">
            {toolCalls.length} MCP tool call{toolCalls.length > 1 ? "s" : ""}
          </span>
          {hasErrors && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-medium">
              Guardrail / error
            </span>
          )}
        </div>
        <span className="text-[11px] text-zinc-500 truncate max-w-[200px]">
          {toolCalls.map((t) => t.name).join(" → ")}
        </span>
      </button>

      {open && (
        <div className="border-t border-zinc-800 divide-y divide-zinc-800/80 max-h-72 overflow-y-auto">
          {toolCalls.map((tc, idx) => (
            <div key={`${tc.name}-${idx}`} className="p-2.5 text-[11px]">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5 font-mono font-semibold text-zinc-200">
                  {tc.isError ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>{tc.name}</span>
                </div>
                {tc.durationMs !== undefined && (
                  <span className="text-zinc-500">{tc.durationMs}ms</span>
                )}
              </div>
              <pre className="bg-zinc-900/90 border border-zinc-800 rounded p-2 text-zinc-300 overflow-x-auto whitespace-pre-wrap break-all">
                <span className="text-zinc-500">args: </span>
                {JSON.stringify(tc.args, null, 2)}
              </pre>
              {tc.result !== undefined && (
                <pre className="mt-1 bg-zinc-900/60 border border-zinc-800/70 rounded p-2 text-zinc-400 overflow-x-auto max-h-36 whitespace-pre-wrap break-all">
                  <span className="text-zinc-500">result: </span>
                  {JSON.stringify(tc.result, null, 2).slice(0, 1200)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
