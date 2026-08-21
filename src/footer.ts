/**
 * StatusbarFooterComponent — the custom footer that replaces Pi's default.
 *
 * Layout:
 *   Line 1: ~/path (branch) • session-name
 *   Line 2: [mode] left-segments ────────── right-segments
 *   Line 3: extension statuses (from other plugins using ctx.ui.setStatus)
 *
 * Line 2 is the pluggable statusbar. Segments from the registry are rendered
 * left-to-right (left position) and right-to-left (right position), separated
 * by the configured separator style. When the terminal is too narrow,
 * lower-priority segments are dropped first.
 */

import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { PiTheme } from "./types.js";

/**
 * Minimal structural type for Pi's ReadonlyFooterDataProvider.
 * The actual type is internal to Pi; we define what we need.
 */
interface FooterDataProvider {
	getGitBranch(): string | null;
	getExtensionStatuses(): ReadonlyMap<string, string>;
	getAvailableProviderCount(): number;
	onBranchChange(callback: () => void): () => void;
}
import type { SegmentRegistry } from "./registry.js";
import type { StatusbarConfig } from "./types.js";
import { getSeparators, joinSegments } from "./separators.js";
import { shortenPath, sanitize } from "./utils.js";

export class StatusbarFooterComponent implements Component {
	constructor(
		private registry: SegmentRegistry,
		private footerData: FooterDataProvider,
		private theme: PiTheme,
		private config: StatusbarConfig,
		private getCwd: () => string,
		private getSessionName: () => string | undefined,
	) {}

	invalidate(): void {
		// No cached state to clear — we render fresh each time.
	}

	render(width: number): string[] {
		const th = this.theme;
		const lines: string[] = [];

		// ── Line 1: PWD + git branch + session name ──────────────────────
		const pathStr = th.fg("muted", shortenPath(this.getCwd()));
		const branch = this.footerData.getGitBranch();
		const branchStr = branch ? th.fg("success", ` (${branch})`) : "";
		const sessionName = this.getSessionName();
		const sessionStr = sessionName ? th.fg("dim", ` • ${sessionName}`) : "";
		lines.push(truncateToWidth(`${pathStr}${branchStr}${sessionStr}`, width, th.fg("dim", "...")));

		// ── Line 2: Pluggable segment bar ────────────────────────────────
		const sep = getSeparators(this.config.separator);
		const hiddenSet = new Set(this.config.hiddenSegments);

		// Render all segments
		const leftSegments = this.registry.getSegments("left", hiddenSet);
		const rightSegments = this.registry.getSegments("right", hiddenSet);

		const leftParts: string[] = [];
		for (const seg of leftSegments) {
			try {
				const text = seg.render(th);
				if (text) leftParts.push(text);
			} catch {
				// Silently skip broken segment renders
			}
		}

		const rightParts: string[] = [];
		for (const seg of rightSegments) {
			try {
				const text = seg.render(th);
				if (text) rightParts.push(text);
			} catch {
				// Silently skip broken segment renders
			}
		}

		const leftStr = joinSegments(leftParts, sep.left);
		const rightStr = joinSegments(rightParts, sep.right);

		const leftWidth = visibleWidth(leftStr);
		const rightWidth = visibleWidth(rightStr);
		const minPadding = 2;
		const totalNeeded = leftWidth + minPadding + rightWidth;

		let segmentLine: string;
		if (totalNeeded <= width) {
			// Both fit — pad between them
			const padding = " ".repeat(width - leftWidth - rightWidth);
			segmentLine = leftStr + padding + rightStr;
		} else if (leftWidth + minPadding <= width) {
			// Only left fits, truncate right
			const availableForRight = width - leftWidth - minPadding;
			if (availableForRight > 0) {
				const truncatedRight = truncateToWidth(rightStr, availableForRight, "");
				const truncatedRightWidth = visibleWidth(truncatedRight);
				const padding = " ".repeat(Math.max(0, width - leftWidth - truncatedRightWidth));
				segmentLine = leftStr + padding + truncatedRight;
			} else {
				segmentLine = truncateToWidth(leftStr, width, "");
			}
		} else {
			// Truncate left, drop right
			segmentLine = truncateToWidth(leftStr, width, "");
		}

		lines.push(segmentLine);

		// ── Line 3: Extension statuses (cooperative with other plugins) ──
		const extensionStatuses = this.footerData.getExtensionStatuses();
		if (extensionStatuses.size > 0) {
			const sortedStatuses = Array.from(extensionStatuses.entries())
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([, text]) => sanitize(text));
			const statusLine = th.fg("dim", sortedStatuses.join(" "));
			lines.push(truncateToWidth(statusLine, width, th.fg("dim", "...")));
		}

		return lines;
	}
}
