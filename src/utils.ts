/**
 * Formatting and display utilities for pi-statusbar.
 */

import type { PiTheme } from "./types.js";

/** Format token counts with k/M abbreviations. */
export function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

/** Format a cost value to a compact string. */
export function formatCost(cost: number): string {
	if (cost === 0) return "$0";
	if (cost < 0.01) return `$${cost.toFixed(4)}`;
	if (cost < 1) return `$${cost.toFixed(3)}`;
	return `$${cost.toFixed(2)}`;
}

/** Replace home directory with ~ in a path. */
export function shortenPath(fullPath: string): string {
	const home = process.env.HOME || process.env.USERPROFILE;
	if (home && fullPath.startsWith(home)) {
		return `~${fullPath.slice(home.length)}`;
	}
	return fullPath;
}

/**
 * Render a smooth gradient progress bar using Unicode fraction blocks.
 *
 * Uses ▰ (filled) and ▱ (empty) for a cleaner, more modern look than
 * traditional block characters. Color shifts based on usage level:
 *   0–60%  → success (green)
 *   60–80% → warning (yellow)
 *   80%+   → error (red)
 *
 * @param percent  Value 0–100
 * @param width    Character width of the bar
 * @param theme    Pi theme for coloring
 * @returns ANSI-colored progress bar string
 */
export function renderGradientBar(percent: number, width: number, theme: PiTheme): string {
	const clamped = Math.max(0, Math.min(100, percent));
	const filled = Math.round((clamped / 100) * width);
	const empty = width - filled;

	const FILL = "▰";
	const EMPTY = "▱";

	const filledStr = FILL.repeat(filled);
	const emptyStr = EMPTY.repeat(empty);

	// Color based on level
	let filledColored: string;
	if (clamped > 80) {
		filledColored = theme.fg("error", filledStr);
	} else if (clamped > 60) {
		filledColored = theme.fg("warning", filledStr);
	} else {
		filledColored = theme.fg("success", filledStr);
	}

	return filledColored + theme.fg("dim", emptyStr);
}

/**
 * Render a compact progress bar using block characters (fallback).
 */
export function renderBar(percent: number, width: number): string {
	const clamped = Math.max(0, Math.min(100, percent));
	const filled = Math.round((clamped / 100) * width);
	const empty = width - filled;
	const FULL = "█";
	const MID = "▓";
	const EMPTY = "░";
	if (filled === 0) return EMPTY.repeat(width);
	if (filled >= width) return FULL.repeat(width);
	return FULL.repeat(filled - 1) + MID + EMPTY.repeat(empty);
}

/**
 * Create a background-colored pill/badge.
 *
 * Composes fg + bg ANSI codes for text on a colored background.
 * Uses raw ANSI to avoid nesting issues with theme.fg/bg resets.
 *
 * @param theme  Pi theme
 * @param bgColor  Background color name (ThemeBg)
 * @param fgColor  Foreground color name (ThemeColor)
 * @param text     Text content (spaces for padding should be included)
 * @returns ANSI string with combined fg+bg
 */
export function pill(theme: PiTheme, bgColor: string, fgColor: string, text: string): string {
	try {
		const bgAnsi = theme.getBgAnsi(bgColor);
		const fgAnsi = theme.getFgAnsi(fgColor);
		const reset = "\x1b[0m";
		return `${bgAnsi}${fgAnsi}${text}${reset}`;
	} catch {
		// Fallback if getBgAnsi/getFgAnsi not available
		return theme.fg(fgColor, text);
	}
}

/**
 * Animated working indicator frames.
 * Returns the current animation frame based on a rotating counter.
 */
const WORK_FRAMES = ["◐", "◓", "◑", "◒"];
let workFrame = 0;

export function nextWorkFrame(): string {
	const frame = WORK_FRAMES[workFrame % WORK_FRAMES.length];
	workFrame++;
	return frame;
}

export function resetWorkFrame(): void {
	workFrame = 0;
}

/**
 * Render a braille sparkline from a data series.
 *
 * Uses Unicode Braille characters (U+2800–U+28FF) to draw a compact
 * sparkline chart. Each character encodes two columns of 4 dots each,
 * giving 8 vertical levels per character.
 *
 * @param data  Array of numbers (most recent last)
 * @param width Character width to fill (each char = 2 data points)
 * @returns Braille sparkline string
 */
export function sparkline(data: number[], width: number): string {
	if (data.length === 0) return " ".repeat(width);

	// Normalize data to 0–3 range (4 levels per braille column)
	const max = Math.max(...data, 1);
	const normalized = data.map((v) => Math.round((v / max) * 3));

	// Pad or trim to fit width (each char = 2 data points)
	const needed = width * 2;
	let points: number[];
	if (normalized.length >= needed) {
		points = normalized.slice(-needed);
	} else {
		points = new Array(needed - normalized.length).fill(0).concat(normalized);
	}

	// Braille dot positions:
	// Left column:  dots 1,2,3,7 (bits 0,1,2,6) → rows 0-3
	// Right column: dots 4,5,6,8 (bits 3,4,5,7) → rows 0-3
	const LEFT_DOTS = [0x01, 0x02, 0x04, 0x40];
	const RIGHT_DOTS = [0x08, 0x10, 0x20, 0x80];

	const chars: string[] = [];
	for (let i = 0; i < points.length; i += 2) {
		const leftVal = points[i];
		const rightVal = points[i + 1] ?? 0;
		let code = 0x2800;
		for (let row = 0; row <= leftVal; row++) code |= LEFT_DOTS[row];
		for (let row = 0; row <= rightVal; row++) code |= RIGHT_DOTS[row];
		chars.push(String.fromCodePoint(code));
	}

	return chars.join("");
}

/**
 * Shorten a model ID for display.
 *
 * "claude-opus-4-20250514" → "opus-4"
 * "qwen38-27b-shared" → "qwen38-27b"
 * "gemini-2.5-pro" → "gemini-2.5-pro"
 */
export function compactModel(modelId: string): string {
	// Strip common prefixes
	let short = modelId
		.replace(/^claude-/, "")
		.replace(/^anthropic\./, "")
		.replace(/-\d{8}$/, "")          // strip date suffix
		.replace(/-shared$/, "")          // strip -shared
		.replace(/-latest$/, "");         // strip -latest
	// If still too long, take first 20 chars
	if (short.length > 24) short = short.slice(0, 24);
	return short;
}

/**
 * Sanitize text for single-line display.
 * Removes newlines, tabs, carriage returns, and collapses whitespace.
 */
export function sanitize(text: string): string {
	return text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim();
}
