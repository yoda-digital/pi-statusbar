/**
 * pi-statusbar protocol types.
 *
 * These define the contract between pi-statusbar (the renderer) and any Pi
 * extension that wants to contribute a segment to the statusbar.
 *
 * Communication happens over Pi's shared EventBus (pi.events). The event bus
 * passes data by reference (Node EventEmitter), so closures and functions in
 * payloads work fine.
 */

/**
 * Pi's Theme type — not re-exported from the virtual module, so we define a
 * minimal structural interface here. The actual Theme object (received in
 * setFooter/setWidget callbacks) has many more methods; this covers what
 * segment render functions need.
 */
export interface PiTheme {
	fg(color: string, text: string): string;
	bg(color: string, text: string): string;
	bold(text: string): string;
	italic(text: string): string;
	underline(text: string): string;
	inverse(text: string): string;
	/** Raw ANSI escape for foreground — for manual composition (fg+bg combos). */
	getFgAnsi(color: string): string;
	/** Raw ANSI escape for background — for manual composition. */
	getBgAnsi(color: string): string;
}

// ─── Event Bus Channels ──────────────────────────────────────────────────────

/** Statusbar is ready and listening for registrations. */
export const CH_READY = "pi-statusbar:ready";

/** A plugin registers one or more segments. */
export const CH_REGISTER = "pi-statusbar:register";

/** A plugin removes all its segments. */
export const CH_UNREGISTER = "pi-statusbar:unregister";

/** A plugin signals its data changed — re-render needed. */
export const CH_UPDATE = "pi-statusbar:update";

// ─── Segment Definition ──────────────────────────────────────────────────────

/** Position of a segment in the statusbar. */
export type SegmentPosition = "left" | "right";

/**
 * A segment is one visual unit in the statusbar.
 *
 * Segments are registered by plugins and rendered by pi-statusbar.
 * The render function is called on every render cycle and must be fast (no I/O).
 */
export interface StatusbarSegmentDef {
	/** Unique segment ID (e.g., 'evolver:status', 'superpowers:todo'). */
	id: string;

	/** Position in the bar. Left segments group left, right segments group right. */
	position: SegmentPosition;

	/**
	 * Priority 0–100. Higher = more important.
	 * When the terminal is too narrow, lower-priority segments are dropped first.
	 * Built-in segments use 70–90. Plugins should use 20–60.
	 */
	priority: number;

	/**
	 * Render the segment content.
	 *
	 * @param theme - Pi's theme for coloring text via theme.fg(color, text).
	 * @returns ANSI-colored string to display, or null/undefined to hide this segment.
	 *
	 * The function is a closure that captures the plugin's internal state.
	 * It is called synchronously during render — keep it fast.
	 */
	render: (theme: PiTheme) => string | null | undefined;
}

// ─── Event Payloads ──────────────────────────────────────────────────────────

/** Payload for CH_REGISTER events. */
export interface StatusbarRegistration {
	/** Plugin ID (e.g., 'pi-evolver', 'pi-superpowers'). Used as the grouping key. */
	pluginId: string;

	/** Segments to register. Replaces any previous segments from this pluginId. */
	segments: StatusbarSegmentDef[];
}

/** Payload for CH_UNREGISTER events. */
export interface StatusbarUnregistration {
	/** Plugin ID whose segments should be removed. */
	pluginId: string;
}

/** Payload for CH_UPDATE events. */
export interface StatusbarUpdateSignal {
	/** Plugin ID that changed. If omitted, all segments re-render. */
	pluginId?: string;
}

// ─── Configuration ───────────────────────────────────────────────────────────

/** Separator style between segments. */
export type SeparatorStyle = "powerline" | "arrow" | "pipe" | "space" | "none";

/** Statusbar configuration. */
export interface StatusbarConfig {
	/** Separator style. Defaults to "pipe". "powerline" requires Nerd Fonts. */
	separator: SeparatorStyle;

	/** Whether to show the context usage as a visual bar. Default: true. */
	contextBar: boolean;

	/** Whether to show sparklines for token burn rate. Default: false (opt-in). */
	sparklines: boolean;

	/** Maximum height in lines. Default: 3 (pwd + stats + segments). */
	maxLines: number;

	/** Segment IDs to hide, even if registered. */
	hiddenSegments: string[];

	/** Custom segment order override. Segments not listed use their default priority. */
	segmentOrder: string[];
}

/** Default configuration. */
export const DEFAULT_CONFIG: StatusbarConfig = {
	separator: "arrow",
	contextBar: true,
	sparklines: true,
	maxLines: 3,
	hiddenSegments: [],
	segmentOrder: [],
};
