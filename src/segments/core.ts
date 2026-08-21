/**
 * Built-in core segments — data sourced from Pi's native ExtensionContext.
 *
 * Visual design:
 *   - Mode indicator: bg-colored pill with animated dot during work
 *   - Context bar: gradient ▰▱ bar with color shift at 60%/80%
 *   - Token stats: bold numbers with directional arrows
 *   - Cost: compact with subscription indicator
 *   - Model: bg-colored pill on the right with thinking level
 *   - Sparkline: braille micro-chart of token burn rate
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { StatusbarSegmentDef } from "../types.js";
import {
	formatCost,
	formatTokens,
	renderGradientBar,
	pill,
	nextWorkFrame,
	resetWorkFrame,
	sparkline,
	compactModel,
} from "../utils.js";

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

	if (!state.isWorking) resetWorkFrame();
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
		// ── Mode indicator (leftmost) ─────────────────────────────────────
		// Background-colored pill: green=idle, teal=working, red=error
		// Animated dot cycles through ◐◓◑◒ during active work
		{
			id: "core:mode",
			position: "left",
			priority: 95,
			render: (theme) => {
				if (state.hasError) {
					return pill(theme, "toolErrorBg", "error", " ✗ ");
				}
				if (state.isWorking) {
					const frame = nextWorkFrame();
					return pill(theme, "toolPendingBg", "accent", ` ${frame} `);
				}
				return pill(theme, "toolSuccessBg", "success", " ● ");
			},
		},

		// ── Context usage bar ─────────────────────────────────────────────
		// Gradient bar: ▰▰▰▰▱▱▱▱▱▱ with color shift at 60%/80%
		// Shows percentage, window size, and auto-compact indicator
		{
			id: "core:context",
			position: "left",
			priority: 85,
			render: (theme) => {
				if (state.contextWindow === 0) return null;

				const pct = state.contextPercent;
				const pctStr = pct !== null ? `${pct.toFixed(0)}%` : "?";
				const windowStr = formatTokens(state.contextWindow);

				// Gradient bar — color shifts based on usage
				const bar = pct !== null
					? renderGradientBar(pct, 10, theme)
					: theme.fg("dim", "▱".repeat(10));

				// Auto-compact indicator
				const auto = state.autoCompact ? theme.fg("dim", " ⟳") : "";

				// Percentage colored by urgency
				let pctColored: string;
				if (pct !== null && pct > 80) {
					pctColored = theme.bold(theme.fg("error", pctStr));
				} else if (pct !== null && pct > 60) {
					pctColored = theme.bold(theme.fg("warning", pctStr));
				} else {
					pctColored = theme.fg("muted", pctStr);
				}

				return `${bar} ${pctColored}${theme.fg("dim", "/" + windowStr)}${auto}`;
			},
		},

		// ── Token stats (input/output/cache) ──────────────────────────────
		// Bold numbers with directional arrows and cache indicators
		{
			id: "core:tokens",
			position: "left",
			priority: 60,
			render: (theme) => {
				const parts: string[] = [];

				if (state.totalInput) {
					parts.push(theme.fg("dim", "↑") + theme.bold(theme.fg("text", formatTokens(state.totalInput))));
				}
				if (state.totalOutput) {
					parts.push(theme.fg("dim", "↓") + theme.bold(theme.fg("text", formatTokens(state.totalOutput))));
				}
				if (state.totalCacheRead) {
					parts.push(theme.fg("success", "⊞") + theme.fg("muted", formatTokens(state.totalCacheRead)));
				}
				if (parts.length === 0) return null;
				return parts.join(" ");
			},
		},

		// ── Sparkline (token burn rate history) ───────────────────────────
		// Braille micro-chart showing per-turn output token trends
		{
			id: "core:sparkline",
			position: "left",
			priority: 35,
			render: (theme) => {
				if (state.tokenHistory.length < 3) return null;
				const chart = sparkline(state.tokenHistory, 6);
				return theme.fg("accent", chart);
			},
		},

		// ── Cost ──────────────────────────────────────────────────────────
		{
			id: "core:cost",
			position: "left",
			priority: 55,
			render: (theme) => {
				if (!state.totalCost && !state.usingSubscription) return null;
				if (state.usingSubscription) {
					return theme.fg("dim", "sub");
				}
				return theme.fg("dim", formatCost(state.totalCost));
			},
		},

		// ── Model name (rightmost) ────────────────────────────────────────
		// Background-colored pill with model name and thinking level
		{
			id: "core:model",
			position: "right",
			priority: 90,
			render: (theme) => {
				let text = compactModel(state.modelId);

				// Show provider prefix if multiple providers
				if (state.providerCount > 1 && state.modelProvider) {
					text = `${state.modelProvider}:${text}`;
				}

				// Thinking level indicator with level-specific colors
				let levelStr = "";
				if (state.modelReasoning) {
					const level = state.thinkingLevel;
					if (level === "off") {
						levelStr = theme.fg("dim", " · off");
					} else {
						// Use Pi's thinking-level-specific colors
						const thinkingColor = `thinking${level.charAt(0).toUpperCase() + level.slice(1)}`;
						try {
							levelStr = " · " + theme.fg(thinkingColor, level);
						} catch {
							levelStr = " · " + theme.fg("accent", level);
						}
					}
				}

				return pill(theme, "selectedBg", "text", ` ${text}${levelStr} `);
			},
		},
	];
}
