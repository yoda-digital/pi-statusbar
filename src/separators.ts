/**
 * Separator rendering for statusbar segments.
 *
 * Supports multiple styles with automatic degradation:
 *   powerline → requires Nerd Fonts (  glyphs)
 *   arrow     → Unicode arrows (▸ ◂)
 *   pipe      → plain pipe character (│)
 *   space     → space only
 *   none      → no separator
 */

import type { SeparatorStyle } from "./types.js";

interface SeparatorGlyphs {
	/** Separator between left-aligned segments (points right). */
	left: string;
	/** Separator between right-aligned segments (points left). */
	right: string;
	/** Thin separator within a segment group. */
	thin: string;
}

const SEPARATORS: Record<SeparatorStyle, SeparatorGlyphs> = {
	powerline: {
		left: "  ",   //  (Powerline right arrow)
		right: "  ",  //  (Powerline left arrow)
		thin: "  ",   //  (Powerline thin right)
	},
	arrow: {
		left: " ▸ ",
		right: " ◂ ",
		thin: " › ",
	},
	pipe: {
		left: " │ ",
		right: " │ ",
		thin: " ┊ ",
	},
	space: {
		left: "  ",
		right: "  ",
		thin: " ",
	},
	none: {
		left: "",
		right: "",
		thin: "",
	},
};

/**
 * Get separator glyphs for a given style.
 */
export function getSeparators(style: SeparatorStyle): SeparatorGlyphs {
	return SEPARATORS[style] || SEPARATORS.pipe;
}

/**
 * Join an array of non-empty strings with a separator.
 * Filters out null/undefined/empty values before joining.
 */
export function joinSegments(parts: (string | null | undefined)[], separator: string): string {
	return parts.filter((p): p is string => Boolean(p && p.length > 0)).join(separator);
}

/**
 * Detect if the terminal likely supports Nerd Fonts.
 *
 * Heuristic: check common env vars that indicate a modern terminal
 * that ships with or commonly uses Nerd Fonts.
 */
export function detectNerdFonts(): boolean {
	const term = process.env.TERM_PROGRAM || "";
	const nerdTerms = ["WezTerm", "iTerm.app", "kitty", "Alacritty", "warp"];
	if (nerdTerms.some((t) => term.toLowerCase().includes(t.toLowerCase()))) return true;

	// Check for explicit PI_STATUSBAR_NERD_FONTS env var
	if (process.env.PI_STATUSBAR_NERD_FONTS === "1") return true;
	if (process.env.PI_STATUSBAR_NERD_FONTS === "0") return false;

	// Default: don't assume Nerd Fonts
	return false;
}

/**
 * Auto-detect the best separator style for the current terminal.
 */
export function autoDetectStyle(): SeparatorStyle {
	if (detectNerdFonts()) return "powerline";
	return "arrow";
}
