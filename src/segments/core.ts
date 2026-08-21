/**
 * Built-in core segments — data sourced from Pi's native ExtensionContext.
 *
 * These segments replicate and enhance the data from Pi's default footer,
 * making it available through the segment registry so it can be reordered,
 * hidden, or extended by configuration.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { StatusbarSegmentDef } from "../types.js";
import { formatCost, formatTokens, renderBar } from "../utils.js";

// ─── State holders (populated by event handlers in index.ts) ─────────────────

export interface CoreState {
	/** Whether the agent is currently streaming/working. */
	isWorking: boolean;
	/** Whether the last operation errored. */
	hasError: boolean;
	/** Current context usage tokens. null = unknown (just after compaction). */
	contextTokens: number | null;
	/** Context window size. */
	contextWindow: number;
	/** Context usage percent. null = unknown. */
	contextPercent: number | null;
	/** Cumulative token counts from session. */
	totalInput: number;
	totalOutput: number;
	totalCacheRead: number;
	totalCacheWrite: number;
	totalCost: number;
	/** Model info. */
	modelId: string;
	modelProvider: string;
	modelReasoning: boolean;
	/** Thinking level. */
	thinkingLevel: string;
	/** Number of available providers. */
	providerCount: number;
	/** Whether auto-compaction is enabled. */
	autoCompact: boolean;
	/** Using OAuth/subscription provider. */
	usingSubscription: boolean;
	/** Token burn rate history (for sparklines). */
	tokenHistory: number[];
}

export function createCoreState(): CoreState {
	return {
		isWorking: false,
		hasError: false,
		contextTokens: null,
		contextWindow: 0,
		contextPercent: null,
		totalInput: 0,
		totalOutput: 0,
		totalCacheRead: 0,
		totalCacheWrite: 0,
		totalCost: 0,
		modelId: "no-model",
		modelProvider: "",
		modelReasoning: false,
		thinkingLevel: "off",
		providerCount: 1,
		autoCompact: true,
		usingSubscription: false,
		tokenHistory: [],
	};
}

/**
 * Refresh core state from the current extension context.
 * Called on session_start and after every turn/message/model change.
 */
export function refreshCoreState(state: CoreState, ctx: ExtensionContext): void {
	const usage = ctx.getContextUsage();
	state.contextTokens = usage?.tokens ?? null;
	state.contextWindow = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
	state.contextPercent = usage?.percent ?? null;

	state.modelId = ctx.model?.id || "no-model";
	state.modelProvider = ctx.model?.provider || "";
	state.modelReasoning = ctx.model?.reasoning ?? false;
	// Note: thinkingLevel is NOT on ExtensionContext — it's tracked via the
	// thinking_level_select event handler in index.ts. Don't overwrite here.
	state.isWorking = !ctx.isIdle();
}

/**
 * Compute cumulative usage from session entries.
 */
export function computeUsageFromSession(state: CoreState, ctx: ExtensionContext): void {
	let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cost = 0;

	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type === "message" && entry.message.role === "assistant") {
			const u = entry.message.usage;
			input += u.input;
			output += u.output;
			cacheRead += u.cacheRead;
			cacheWrite += u.cacheWrite;
			cost += u.cost.total;
		}
	}

	state.totalInput = input;
	state.totalOutput = output;
	state.totalCacheRead = cacheRead;
	state.totalCacheWrite = cacheWrite;
	state.totalCost = cost;

	// Track output tokens for sparkline history
	if (output > 0) {
		state.tokenHistory.push(output);
		if (state.tokenHistory.length > 40) state.tokenHistory.shift();
	}
}

// ─── Segment Definitions ─────────────────────────────────────────────────────

/**
 * Create all built-in core segments.
 * Each segment captures the shared CoreState by reference.
 */
export function createCoreSegments(state: CoreState): StatusbarSegmentDef[] {
	return [
		// ── Mode indicator (leftmost) ────────────────────────────────────
		{
			id: "core:mode",
			position: "left",
			priority: 95,
			render: (theme) => {
				if (state.hasError) return theme.fg("error", "✗");
				if (state.isWorking) return theme.fg("accent", "●");
				return theme.fg("success", "●");
			},
		},

		// ── Context usage bar ────────────────────────────────────────────
		{
			id: "core:context",
			position: "left",
			priority: 85,
			render: (theme) => {
				if (state.contextWindow === 0) return null;

				const pct = state.contextPercent;
				const pctStr = pct !== null ? `${pct.toFixed(0)}%` : "?";
				const bar = pct !== null ? renderBar(pct, 8) : "░".repeat(8);
				const windowStr = formatTokens(state.contextWindow);

				// Auto-compact indicator
				const auto = state.autoCompact ? " ⟳" : "";

				// Color based on usage level
				let colorize: (s: string) => string;
				if (pct !== null && pct > 90) {
					colorize = (s) => theme.fg("error", s);
				} else if (pct !== null && pct > 70) {
					colorize = (s) => theme.fg("warning", s);
				} else {
					colorize = (s) => theme.fg("muted", s);
				}

				return colorize(`${bar} ${pctStr}/${windowStr}${auto}`);
			},
		},

		// ── Token stats (input/output/cache) ─────────────────────────────
		{
			id: "core:tokens",
			position: "left",
			priority: 60,
			render: (theme) => {
				const parts: string[] = [];
				if (state.totalInput) parts.push(`↑${formatTokens(state.totalInput)}`);
				if (state.totalOutput) parts.push(`↓${formatTokens(state.totalOutput)}`);
				if (state.totalCacheRead) parts.push(`${theme.fg("success", "R")}${formatTokens(state.totalCacheRead)}`);
				if (state.totalCacheWrite) parts.push(`${theme.fg("warning", "W")}${formatTokens(state.totalCacheWrite)}`);
				if (parts.length === 0) return null;
				return theme.fg("dim", parts.join(" "));
			},
		},

		// ── Cost ─────────────────────────────────────────────────────────
		{
			id: "core:cost",
			position: "left",
			priority: 55,
			render: (theme) => {
				if (!state.totalCost && !state.usingSubscription) return null;
				const sub = state.usingSubscription ? " sub" : "";
				return theme.fg("dim", `${formatCost(state.totalCost)}${sub}`);
			},
		},

		// ── Model name (rightmost) ───────────────────────────────────────
		{
			id: "core:model",
			position: "right",
			priority: 90,
			render: (theme) => {
				let text = state.modelId;

				// Show provider prefix if multiple providers
				if (state.providerCount > 1 && state.modelProvider) {
					text = `(${state.modelProvider}) ${text}`;
				}

				// Thinking level for reasoning models
				if (state.modelReasoning && state.thinkingLevel !== "off") {
					text = `${text} • ${state.thinkingLevel}`;
				} else if (state.modelReasoning) {
					text = `${text} • thinking off`;
				}

				return theme.fg("dim", text);
			},
		},
	];
}
