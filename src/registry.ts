/**
 * Segment Registry — manages all registered statusbar segments.
 *
 * Plugins register segments via the event bus. The registry stores them,
 * handles priority ordering, and provides the render-time segment list.
 */

import type { SegmentPosition, StatusbarSegmentDef } from "./types.js";

export class SegmentRegistry {
	/** pluginId → segments */
	private plugins = new Map<string, StatusbarSegmentDef[]>();

	/** Callback invoked when segments change (triggers re-render). */
	private onChange: (() => void) | null = null;

	setOnChange(fn: () => void): void {
		this.onChange = fn;
	}

	/** Register segments from a plugin. Replaces any previous registration for this pluginId. */
	register(pluginId: string, segments: StatusbarSegmentDef[]): void {
		this.plugins.set(pluginId, segments);
		this.onChange?.();
	}

	/** Remove all segments from a plugin. */
	unregister(pluginId: string): void {
		if (this.plugins.delete(pluginId)) {
			this.onChange?.();
		}
	}

	/** Signal that a plugin's data changed — triggers re-render. */
	notifyUpdate(): void {
		this.onChange?.();
	}

	/** Get all visible segments for a position, sorted by priority (highest first). */
	getSegments(position: SegmentPosition, hiddenIds: Set<string> = new Set()): StatusbarSegmentDef[] {
		const all: StatusbarSegmentDef[] = [];
		for (const segments of this.plugins.values()) {
			for (const seg of segments) {
				if (seg.position === position && !hiddenIds.has(seg.id)) {
					all.push(seg);
				}
			}
		}
		return all.sort((a, b) => b.priority - a.priority);
	}

	/** Get all registered segment IDs. */
	getAllIds(): string[] {
		const ids: string[] = [];
		for (const segments of this.plugins.values()) {
			for (const seg of segments) ids.push(seg.id);
		}
		return ids;
	}

	/** Get all registered plugin IDs. */
	getPluginIds(): string[] {
		return Array.from(this.plugins.keys());
	}

	/** Check if any segments are registered. */
	hasSegments(): boolean {
		for (const segments of this.plugins.values()) {
			if (segments.length > 0) return true;
		}
		return false;
	}

	/** Clear all registrations. */
	clear(): void {
		this.plugins.clear();
	}
}
