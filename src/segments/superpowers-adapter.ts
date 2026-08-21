/**
 * Superpowers Adapter — fallback data source for pi-superpowers.
 *
 * When pi-superpowers hasn't registered its own statusbar segments,
 * this adapter intercepts tool_result events for the 'todo' and 'subagent'
 * tools to reconstruct display state.
 *
 * Visual design:
 *   Todo: mini progress bar ✓3 ◐1 ○2 (3/6)
 *   Subagent: ⚡ running/done/failed with bg-colored activity indicator
 */

import type { StatusbarSegmentDef } from "../types.js";
import { pill } from "../utils.js";

// ─── Adapter State ───────────────────────────────────────────────────────────

export interface SuperpowersAdapterState {
	/** Total todos. */
	todoTotal: number;
	/** Completed todos. */
	todoDone: number;
	/** In-progress todos. */
	todoInProgress: number;
	/** Active subagent dispatches. */
	subagentRunning: number;
	/** Completed subagent dispatches in this session. */
	subagentCompleted: number;
	/** Failed subagent dispatches in this session. */
	subagentFailed: number;
	/** Whether the superpowers bootstrap is injected (detected from messages). */
	bootstrapActive: boolean;
	/** Detected methodology phase. */
	phase: string | null;
	/** Whether we've seen any superpowers-related tool calls. */
	detected: boolean;
}

export function createSuperpowersAdapterState(): SuperpowersAdapterState {
	return {
		todoTotal: 0,
		todoDone: 0,
		todoInProgress: 0,
		subagentRunning: 0,
		subagentCompleted: 0,
		subagentFailed: 0,
		bootstrapActive: false,
		phase: null,
		detected: false,
	};
}

/**
 * Update state from a tool_result event.
 */
export function handleToolResult(
	state: SuperpowersAdapterState,
	toolName: string,
	details: unknown,
	isError: boolean,
): void {
	if (toolName === "todo") {
		state.detected = true;
		const d = details as {
			action?: string;
			todos?: Array<{ done?: boolean; inProgress?: boolean }>;
			nextId?: number;
		} | undefined;
		if (d?.todos) {
			state.todoTotal = d.todos.length;
			state.todoDone = d.todos.filter((t) => t.done).length;
			state.todoInProgress = d.todos.filter((t) => t.inProgress && !t.done).length;
		}
	}

	if (toolName === "subagent") {
		state.detected = true;
		const d = details as {
			mode?: string;
			results?: Array<{ exitCode?: number }>;
		} | undefined;
		if (d?.results) {
			const running = d.results.filter((r) => r.exitCode === -1).length;
			const done = d.results.filter((r) => r.exitCode !== undefined && r.exitCode !== -1 && r.exitCode === 0).length;
			const failed = d.results.filter((r) => r.exitCode !== undefined && r.exitCode !== -1 && r.exitCode !== 0).length;
			state.subagentRunning = running;
			state.subagentCompleted += done;
			state.subagentFailed += failed;
		}
	}
}

/**
 * Update state from a tool_execution_start event.
 */
export function handleToolStart(
	state: SuperpowersAdapterState,
	toolName: string,
): void {
	if (toolName === "subagent") {
		state.detected = true;
		state.subagentRunning++;
	}
}

/**
 * Update state from a tool_execution_end event.
 */
export function handleToolEnd(
	state: SuperpowersAdapterState,
	toolName: string,
	isError: boolean,
): void {
	if (toolName === "subagent") {
		state.subagentRunning = Math.max(0, state.subagentRunning - 1);
		if (isError) state.subagentFailed++;
		else state.subagentCompleted++;
	}
}

/**
 * Detect bootstrap from system prompt content.
 */
export function detectBootstrap(systemPrompt: string): boolean {
	return systemPrompt.includes("<EXTREMELY_IMPORTANT>") && systemPrompt.includes("superpowers");
}

// ─── Segment Definitions ─────────────────────────────────────────────────────

/**
 * Create superpowers adapter segments.
 */
export function createSuperpowersAdapterSegments(state: SuperpowersAdapterState): StatusbarSegmentDef[] {
	return [
		// ── Todo segment ─────────────────────────────────────────────────
		// Shows done✓/in-progress◐/pending○ with fraction
		{
			id: "superpowers:todo",
			position: "left",
			priority: 45,
			render: (theme) => {
				if (!state.detected || state.todoTotal === 0) return null;

				const pending = state.todoTotal - state.todoDone - state.todoInProgress;

				// Mini progress: checkmarks, spinners, circles
				const parts: string[] = [];

				if (state.todoDone > 0) {
					parts.push(theme.fg("success", `${state.todoDone}✓`));
				}
				if (state.todoInProgress > 0) {
					parts.push(theme.fg("warning", `${state.todoInProgress}◐`));
				}
				if (pending > 0) {
					parts.push(theme.fg("dim", `${pending}○`));
				}

				// Fraction as dim context
				const fraction = theme.fg("dim", `(${state.todoDone}/${state.todoTotal})`);

				return parts.join(theme.fg("dim", "·")) + " " + fraction;
			},
		},

		// ── Subagent segment ─────────────────────────────────────────────
		// Activity indicator with bg pill when agents are running
		{
			id: "superpowers:subagent",
			position: "left",
			priority: 42,
			render: (theme) => {
				if (!state.detected) return null;
				if (state.subagentRunning === 0 && state.subagentCompleted === 0 && state.subagentFailed === 0) {
					return null;
				}

				const parts: string[] = [];

				if (state.subagentRunning > 0) {
					// Active agents get a bg-colored indicator
					parts.push(pill(theme, "toolPendingBg", "accent", ` ⚡${state.subagentRunning} `));
				}
				if (state.subagentCompleted > 0) {
					parts.push(theme.fg("success", `${state.subagentCompleted}✓`));
				}
				if (state.subagentFailed > 0) {
					parts.push(theme.fg("error", `${state.subagentFailed}✗`));
				}

				return parts.join(" ");
			},
		},
	];
}
