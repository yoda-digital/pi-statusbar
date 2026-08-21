/**
 * Evolver Adapter — fallback data source for pi-evolver.
 *
 * When pi-evolver hasn't registered its own statusbar segments (older version
 * without event bus support), this adapter reads evolve.json directly from
 * disk and creates display segments from it.
 *
 * Visual design:
 *   ◆ badge with learning/candidate/skill counts
 *   Candidates flash warning color when many are pending review
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { StatusbarSegmentDef } from "../types.js";
import { pill } from "../utils.js";

// ─── Evolver DB types (minimal subset for reading) ───────────────────────────

interface Learning {
	id: string;
	fails: number;
	successes: number;
	quarantine: number;
	accepted: boolean;
	rejected: boolean;
	lastTs: number;
}

interface EvolveDB {
	version: number;
	learnings: Record<string, Learning>;
	updatedAt: number;
}

// ─── Adapter State ───────────────────────────────────────────────────────────

export interface EvolverAdapterState {
	storeDir: string;
	db: EvolveDB | null;
	lastReadTs: number;
}

export function createEvolverAdapterState(): EvolverAdapterState {
	const storeDir = process.env.PI_EVOLVER_DIR || join(process.env.HOME || "~", ".pi", "evolver");
	return { storeDir, db: null, lastReadTs: 0 };
}

/**
 * Read the evolver DB from disk. Cached for 5 seconds to avoid excessive I/O.
 */
function readDB(state: EvolverAdapterState): EvolveDB | null {
	const now = Date.now();
	if (state.db && now - state.lastReadTs < 5000) return state.db;

	const dbPath = join(state.storeDir, "evolve.json");
	try {
		if (!existsSync(dbPath)) return null;
		const raw = readFileSync(dbPath, "utf8");
		state.db = JSON.parse(raw) as EvolveDB;
		state.lastReadTs = now;
		return state.db;
	} catch {
		return state.db;
	}
}

/** Count generated skill directories. */
function countSkills(storeDir: string): number {
	const skillsDir = join(storeDir, "skills");
	try {
		if (!existsSync(skillsDir)) return 0;
		return readdirSync(skillsDir, { withFileTypes: true })
			.filter((d) => d.isDirectory())
			.length;
	} catch {
		return 0;
	}
}

// ─── Segment Definitions ─────────────────────────────────────────────────────

/**
 * Create evolver adapter segments.
 * These read directly from disk as a fallback.
 */
export function createEvolverAdapterSegments(state: EvolverAdapterState): StatusbarSegmentDef[] {
	return [
		{
			id: "evolver:status",
			position: "left",
			priority: 40,
			render: (theme) => {
				const db = readDB(state);
				if (!db) return null;

				const learnings = Object.values(db.learnings);
				if (learnings.length === 0) return null;

				const total = learnings.length;
				const candidates = learnings.filter(
					(l) => !l.accepted && !l.rejected && l.quarantine > 0,
				).length;
				const accepted = learnings.filter((l) => l.accepted).length;
				const skills = countSkills(state.storeDir);

				// Badge label
				const label = theme.bold(theme.fg("accent", "◆"));

				// Counts with visual hierarchy
				const parts: string[] = [label];
				parts.push(theme.fg("muted", `${total}`));

				if (candidates > 0) {
					// Candidates flash warning when many pending
					const candColor = candidates > 5 ? "warning" : "muted";
					parts.push(theme.fg(candColor, `${candidates}C`));
				}
				if (accepted > 0) {
					parts.push(theme.fg("success", `${accepted}A`));
				}
				if (skills > 0) {
					parts.push(theme.fg("accent", `${skills}S`));
				}

				return parts.join(theme.fg("dim", "·"));
			},
		},
	];
}
