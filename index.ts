/**
 * pi-statusbar — pluggable, extensible statusbar for the Pi coding agent.
 *
 * Architecture:
 *   - pi-statusbar owns the footer via ctx.ui.setFooter()
 *   - Built-in segments display core Pi data (model, context, tokens, cost)
 *   - Other plugins register segments via Pi's event bus (pi.events)
 *   - Adapter segments provide fallback data for pi-evolver and pi-superpowers
 *     when those plugins don't emit statusbar events natively
 *
 * Event bus protocol:
 *   'pi-statusbar:ready'      — statusbar → plugins: "I'm listening, register now"
 *   'pi-statusbar:register'   — plugin → statusbar: register segments
 *   'pi-statusbar:unregister' — plugin → statusbar: remove segments
 *   'pi-statusbar:update'     — plugin → statusbar: data changed, re-render
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SegmentRegistry } from "./src/registry.js";
import { StatusbarFooterComponent } from "./src/footer.js";
import {
	type CoreState,
	createCoreState,
	createCoreSegments,
	refreshCoreState,
	computeUsageFromSession,
} from "./src/segments/core.js";
import {
	type EvolverAdapterState,
	createEvolverAdapterState,
	createEvolverAdapterSegments,
} from "./src/segments/evolver-adapter.js";
import {
	type SuperpowersAdapterState,
	createSuperpowersAdapterState,
	createSuperpowersAdapterSegments,
	handleToolResult as spHandleToolResult,
	handleToolEnd as spHandleToolEnd,
	detectBootstrap,
} from "./src/segments/superpowers-adapter.js";
import {
	type StatusbarConfig,
	type StatusbarRegistration,
	type StatusbarUnregistration,
	CH_READY,
	CH_REGISTER,
	CH_UNREGISTER,
	CH_UPDATE,
	DEFAULT_CONFIG,
} from "./src/types.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export default function piStatusbar(pi: ExtensionAPI) {
	// ── State ─────────────────────────────────────────────────────────────
	const registry = new SegmentRegistry();
	const coreState: CoreState = createCoreState();
	const evolverState: EvolverAdapterState = createEvolverAdapterState();
	const spState: SuperpowersAdapterState = createSuperpowersAdapterState();

	// Load config from ~/.pi/agent/statusbar.json (if exists)
	const config: StatusbarConfig = { ...DEFAULT_CONFIG };
	loadConfig(config);

	// Track whether native plugins registered (to skip adapters)
	const nativePlugins = new Set<string>();

	// ── Registry Setup ────────────────────────────────────────────────────
	// Register built-in core segments
	registry.register("core", createCoreSegments(coreState));

	// Register adapter segments (will be superseded if native plugins register)
	registry.register("pi-evolver", createEvolverAdapterSegments(evolverState));
	registry.register("pi-superpowers", createSuperpowersAdapterSegments(spState));

	// ── Event Bus: Listen for plugin registrations ────────────────────────
	pi.events.on(CH_REGISTER, (data: unknown) => {
		const reg = data as StatusbarRegistration;
		if (!reg?.pluginId || !reg?.segments) return;
		nativePlugins.add(reg.pluginId);
		registry.register(reg.pluginId, reg.segments);
	});

	pi.events.on(CH_UNREGISTER, (data: unknown) => {
		const unreg = data as StatusbarUnregistration;
		if (!unreg?.pluginId) return;
		nativePlugins.delete(unreg.pluginId);
		registry.unregister(unreg.pluginId);
	});

	pi.events.on(CH_UPDATE, (_data: unknown) => {
		registry.notifyUpdate();
	});

	// ── Session Start: Set up footer and emit ready ───────────────────────
	pi.on("session_start", async (_event, ctx) => {
		// Refresh state from session
		refreshCoreState(coreState, ctx);
		computeUsageFromSession(coreState, ctx);

		// Detect superpowers bootstrap
		try {
			spState.bootstrapActive = detectBootstrap(ctx.getSystemPrompt());
		} catch { /* ignore */ }

		// Set up the custom footer
		setupFooter(ctx);

		// Tell other plugins we're ready for registrations
		pi.events.emit(CH_READY, null);
	});

	// ── Animation timer for working indicator ────────────────────────────
	// Cycles the mode dot (◐◓◑◒) every 250ms while the agent is working.
	let animTimer: ReturnType<typeof setInterval> | null = null;

	function startAnimation(): void {
		if (animTimer) return;
		animTimer = setInterval(() => {
			if (coreState.isWorking) registry.notifyUpdate();
		}, 250);
	}

	function stopAnimation(): void {
		if (animTimer) {
			clearInterval(animTimer);
			animTimer = null;
		}
	}

	// ── Agent lifecycle events ────────────────────────────────────────────
	pi.on("agent_start", async (_event, ctx) => {
		coreState.isWorking = true;
		coreState.hasError = false;
		startAnimation();
		registry.notifyUpdate();
	});

	pi.on("agent_end", async (_event, ctx) => {
		coreState.isWorking = false;
		stopAnimation();
		refreshCoreState(coreState, ctx);
		computeUsageFromSession(coreState, ctx);
		registry.notifyUpdate();
	});

	pi.on("turn_end", async (_event, ctx) => {
		refreshCoreState(coreState, ctx);
		computeUsageFromSession(coreState, ctx);
		registry.notifyUpdate();
	});

	pi.on("message_end", async (_event, ctx) => {
		refreshCoreState(coreState, ctx);
		computeUsageFromSession(coreState, ctx);
		registry.notifyUpdate();
	});

	// ── Model/thinking changes ────────────────────────────────────────────
	pi.on("model_select", async (event, ctx) => {
		coreState.modelId = event.model?.id || "no-model";
		coreState.modelProvider = event.model?.provider || "";
		coreState.modelReasoning = event.model?.reasoning ?? false;
		registry.notifyUpdate();
	});

	pi.on("thinking_level_select", async (event) => {
		coreState.thinkingLevel = event.level || "off";
		registry.notifyUpdate();
	});

	// ── Compaction events ─────────────────────────────────────────────────
	pi.on("session_compact", async (_event, ctx) => {
		coreState.contextTokens = null;
		coreState.contextPercent = null;
		computeUsageFromSession(coreState, ctx);
		registry.notifyUpdate();
	});

	// ── Tool events (for superpowers adapter) ─────────────────────────────
	pi.on("tool_result", async (event) => {
		// Only use adapter if superpowers hasn't registered natively
		if (!nativePlugins.has("pi-superpowers")) {
			spHandleToolResult(spState, event.toolName, event.details, event.isError);
		}
	});

	pi.on("tool_execution_end", async (event) => {
		if (!nativePlugins.has("pi-superpowers")) {
			spHandleToolEnd(spState, event.toolName, event.isError);
		}
		// Track errors for the mode indicator
		if (event.isError) {
			coreState.hasError = true;
			registry.notifyUpdate();
		}
	});

	// ── Commands ──────────────────────────────────────────────────────────
	pi.registerCommand("statusbar", {
		description: "pi-statusbar: status | segments | hide <id> | show <id> | separator <style> | reset",
		getArgumentCompletions: (prefix: string) => {
			const subs = ["status", "segments", "hide", "show", "separator", "reset"]
				.filter((s) => s.startsWith(prefix));
			return subs.length ? subs.map((s) => ({ value: s, label: s })) : null;
		},
		async handler(raw, ctx) {
			const [cmd, ...rest] = (raw || "status").trim().split(/\s+/);
			const arg = rest.join(" ");
			const say = (m: string, level: "info" | "warning" | "error" = "info") =>
				ctx.ui.notify(m, level);

			if (cmd === "status" || !cmd) {
				const pluginIds = registry.getPluginIds();
				const allIds = registry.getAllIds();
				const nativeList = nativePlugins.size > 0
					? Array.from(nativePlugins).join(", ")
					: "(none)";
				say(
					`pi-statusbar v1.0.0\n` +
					`separator: ${config.separator}\n` +
					`segments: ${allIds.length} (from ${pluginIds.length} plugins)\n` +
					`native plugins: ${nativeList}\n` +
					`hidden: ${config.hiddenSegments.length > 0 ? config.hiddenSegments.join(", ") : "(none)"}`,
				);
			} else if (cmd === "segments") {
				const allLeft = registry.getSegments("left");
				const allRight = registry.getSegments("right");
				const lines: string[] = ["LEFT (priority order):"];
				for (const s of allLeft) {
					const hidden = config.hiddenSegments.includes(s.id) ? " [HIDDEN]" : "";
					lines.push(`  ${s.id} (p${s.priority})${hidden}`);
				}
				lines.push("RIGHT (priority order):");
				for (const s of allRight) {
					const hidden = config.hiddenSegments.includes(s.id) ? " [HIDDEN]" : "";
					lines.push(`  ${s.id} (p${s.priority})${hidden}`);
				}
				say(lines.join("\n"));
			} else if (cmd === "hide") {
				if (!arg) { say("Usage: /statusbar hide <segment-id>", "warning"); return; }
				if (!config.hiddenSegments.includes(arg)) {
					config.hiddenSegments.push(arg);
					saveConfig(config);
					registry.notifyUpdate();
					say(`Hidden segment: ${arg}`);
				} else {
					say(`Segment already hidden: ${arg}`, "warning");
				}
			} else if (cmd === "show") {
				if (!arg) { say("Usage: /statusbar show <segment-id>", "warning"); return; }
				const idx = config.hiddenSegments.indexOf(arg);
				if (idx >= 0) {
					config.hiddenSegments.splice(idx, 1);
					saveConfig(config);
					registry.notifyUpdate();
					say(`Showing segment: ${arg}`);
				} else {
					say(`Segment not hidden: ${arg}`, "warning");
				}
			} else if (cmd === "separator") {
				const valid = ["powerline", "arrow", "pipe", "space", "none"];
				if (!valid.includes(arg)) {
					say(`Valid separators: ${valid.join(", ")}`, "warning");
					return;
				}
				config.separator = arg as any;
				saveConfig(config);
				registry.notifyUpdate();
				say(`Separator set to: ${arg}`);
			} else if (cmd === "reset") {
				Object.assign(config, DEFAULT_CONFIG);
				saveConfig(config);
				registry.notifyUpdate();
				say("Configuration reset to defaults");
			} else {
				say(`Unknown subcommand: ${cmd}. Try: status | segments | hide | show | separator | reset`, "warning");
			}
		},
	});

	// ── Footer Setup ─────────────────────────────────────────────────────

	let footerSet = false;

	function setupFooter(ctx: ExtensionContext): void {
		if (footerSet) return;
		if (!ctx.hasUI) return;

		// Wire registry changes to TUI re-render via footer invalidation
		let footerComponent: StatusbarFooterComponent | null = null;

		ctx.ui.setFooter((tui, theme, footerData) => {
			// Update provider count from footer data
			coreState.providerCount = footerData.getAvailableProviderCount();

			footerComponent = new StatusbarFooterComponent(
				registry,
				footerData,
				theme,
				config,
				() => ctx.cwd,
				() => ctx.sessionManager.getSessionName?.() ?? undefined,
			);

			// When registry data changes, request TUI re-render
			registry.setOnChange(() => {
				tui.requestRender();
			});

			// Watch for git branch changes
			footerData.onBranchChange(() => {
				tui.requestRender();
			});

			return footerComponent;
		});

		footerSet = true;
	}
}

// ─── Config persistence ──────────────────────────────────────────────────────

const CONFIG_PATH = join(process.env.HOME || "~", ".pi", "agent", "statusbar.json");

function loadConfig(config: StatusbarConfig): void {
	try {
		if (!existsSync(CONFIG_PATH)) return;
		const raw = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
		if (raw.separator) config.separator = raw.separator;
		if (typeof raw.contextBar === "boolean") config.contextBar = raw.contextBar;
		if (typeof raw.sparklines === "boolean") config.sparklines = raw.sparklines;
		if (typeof raw.maxLines === "number") config.maxLines = raw.maxLines;
		if (Array.isArray(raw.hiddenSegments)) config.hiddenSegments = raw.hiddenSegments;
		if (Array.isArray(raw.segmentOrder)) config.segmentOrder = raw.segmentOrder;
	} catch {
		// Silently ignore config errors — use defaults
	}
}

function saveConfig(config: StatusbarConfig): void {
	try {
		const { writeFileSync, mkdirSync } = require("node:fs");
		const { dirname } = require("node:path");
		mkdirSync(dirname(CONFIG_PATH), { recursive: true });
		writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
	} catch {
		// Silently ignore save errors
	}
}
