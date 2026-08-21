/**
 * Evolver Adapter — fallback data source for pi-evolver.
 *
 * When pi-evolver hasn't registered its own statusbar segments (older version
 * without event bus support), this adapter reads evolve.json directly from
 * disk and creates display segments from it.
 *
 * If pi-evolver DOES register natively, these adapter segments are superseded
 * (the registry replaces segments by pluginId).
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { StatusbarSegmentDef } from "../types.js";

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
		return state.db; // return stale data on read error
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

				const parts: string[] = [theme.fg("accent", "EVO")];
				parts.push(`${total}L`);

				if (candidates > 0) {
					parts.push(theme.fg("warning", `${candidates}C`));
				}
				if (accepted > 0) {
					parts.push(theme.fg("success", `${accepted}A`));
				}
				if (skills > 0) {
					parts.push(theme.fg("dim", `${skills}S`));
				}

				return parts.join(" ");
			},
		},
	];
}
