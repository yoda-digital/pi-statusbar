# pi-statusbar

Pluggable, extensible statusbar for the [Pi coding agent](https://github.com/earendil-works/pi). Everything is a plugin — other Pi extensions register segments via the event bus.

## What It Does

pi-statusbar replaces Pi's default footer with a fully customizable statusbar that:

- **Displays core Pi data** — model, context usage, tokens (input/output/cache), cost, git branch, working directory
- **Accepts segments from other plugins** — any Pi extension can register statusbar segments via the event bus
- **Adapts to pi-evolver and pi-superpowers** — built-in adapter segments provide fallback data when those plugins don't emit events natively; superseded automatically when they do
- **Configurable** — separator styles, hidden segments, custom ordering, all persisted to `~/.pi/agent/statusbar.json`

## Installation

```bash
pi install pi-statusbar
```

Or clone into your Pi extensions directory:

```bash
cd ~/.pi/extensions
git clone https://github.com/yoda-digital/pi-statusbar.git
```

## Layout

```
~/projects/my-app (main) • my-session              ← Line 1: PWD + git + session
● ██████▓░░░ 67%/200k ⟳ │ ↑12k ↓8k R45k │ $0.23  opus-4 • high  ← Line 2: Segments
evolver: 42 patterns · superpowers: brainstorming   ← Line 3: Extension statuses
```

**Line 2** is the pluggable statusbar. Left segments group left, right segments group right, separated by the configured separator style. When the terminal is too narrow, lower-priority segments are dropped first.

## Built-in Segments

| Segment | Position | Priority | Content |
|---------|----------|----------|---------|
| `core:mode` | left | 95 | Working/idle/error indicator (●/✗) |
| `core:context` | left | 85 | Context usage bar + percentage + window size |
| `core:tokens` | left | 60 | Input/output/cache read/cache write token counts |
| `core:cost` | left | 55 | Session cost (or "sub" for subscription) |
| `core:model` | right | 90 | Model name, provider, thinking level |
| `evolver:status` | left | 40 | Learnings, candidates, accepted, skills (adapter) |
| `superpowers:todo` | left | 45 | Todo progress: done/in-progress/pending (adapter) |
| `superpowers:subagent` | left | 42 | Active/completed/failed subagent dispatches (adapter) |

## Plugin Integration

### Registering Segments (for plugin authors)

Any Pi extension can contribute segments to the statusbar via the event bus:

```typescript
// In your Pi extension:
export default function myPlugin(pi: ExtensionAPI) {
  // Listen for statusbar ready signal
  pi.events.on("pi-statusbar:ready", () => {
    pi.events.emit("pi-statusbar:register", {
      pluginId: "my-plugin",
      segments: [
        {
          id: "my-plugin:status",
          position: "left",   // "left" or "right"
          priority: 30,       // 0-100, higher = more important
          render: (theme) => {
            // Return colored string, or null to hide
            return theme.fg("accent", "MY") + " ready";
          },
        },
      ],
    });
  });

  // Signal data changed — triggers re-render
  pi.events.emit("pi-statusbar:update", { pluginId: "my-plugin" });
}
```

### Event Bus Protocol

| Channel | Direction | Payload |
|---------|-----------|---------|
| `pi-statusbar:ready` | statusbar → plugins | `null` — "I'm listening, register now" |
| `pi-statusbar:register` | plugin → statusbar | `{ pluginId, segments[] }` |
| `pi-statusbar:unregister` | plugin → statusbar | `{ pluginId }` |
| `pi-statusbar:update` | plugin → statusbar | `{ pluginId? }` — data changed, re-render |

### pi-evolver & pi-superpowers Integration

pi-statusbar ships with **adapter segments** that provide data for pi-evolver and pi-superpowers out of the box:

- **Evolver adapter**: Reads `~/.pi/evolver/evolve.json` from disk (cached, 5s TTL) to display learning/candidate/skill counts
- **Superpowers adapter**: Intercepts `todo` and `subagent` tool events to reconstruct display state

When pi-evolver or pi-superpowers register their own segments natively (via `pi-statusbar:register`), the adapter segments are automatically superseded — the registry replaces segments by `pluginId`.

## Commands

```
/statusbar status       Show statusbar info (version, separator, segment count)
/statusbar segments     List all registered segments with priorities
/statusbar hide <id>    Hide a segment (e.g., /statusbar hide core:cost)
/statusbar show <id>    Show a previously hidden segment
/statusbar separator <style>   Change separator style
/statusbar reset        Reset configuration to defaults
```

## Separator Styles

| Style | Look | Requirement |
|-------|------|-------------|
| `powerline` | ` ` ` ` ` ` | Nerd Fonts |
| `arrow` | ` ▸ ` ` ◂ ` ` › ` | Unicode |
| `pipe` | ` │ ` ` │ ` ` ┊ ` | Unicode (default) |
| `space` | `  ` | None |
| `none` | (no separator) | None |

Set via command (`/statusbar separator powerline`) or env var (`PI_STATUSBAR_NERD_FONTS=1` for auto-detection).

## Configuration

Persisted to `~/.pi/agent/statusbar.json`:

```json
{
  "separator": "pipe",
  "contextBar": true,
  "sparklines": false,
  "maxLines": 3,
  "hiddenSegments": [],
  "segmentOrder": []
}
```

## Visual Features

- **Context usage bar** — block characters (█▓░) with color-coded thresholds: green (<70%), yellow (70-90%), red (>90%)
- **Braille sparklines** — Unicode braille characters for token burn rate history (opt-in via config)
- **Preattentive color** — green/yellow/red for status, processed in <250ms without conscious thought
- **Adaptive layout** — lower-priority segments drop first when terminal narrows
- **Auto-compact indicator** — ⟳ shown when auto-compaction is enabled

## Architecture

```
┌─────────────────────────────────────────────────┐
│                Pi Agent Runtime                  │
│                                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │pi-evolver│  │pi-superpw│  │ pi-statusbar │   │
│  │          │  │          │  │              │   │
│  │ emits:   │  │ emits:   │  │ listens:     │   │
│  │ register │  │ register │  │ register     │   │
│  └────┬─────┘  └────┬─────┘  └──────┬───────┘   │
│       └──────────────┼───────────────┘           │
│                      ▼                           │
│           ┌─────────────────┐                    │
│           │ Segment Registry│                    │
│           │ left[] │ right[]│                    │
│           └────────┬────────┘                    │
│                    ▼                             │
│           ctx.ui.setFooter()                     │
└─────────────────────────────────────────────────┘
```

## Development

```bash
# Clone
git clone https://github.com/yoda-digital/pi-statusbar.git

# Install in Pi (symlink for development)
ln -s $(pwd)/pi-statusbar ~/.pi/extensions/pi-statusbar
```

This is a TypeScript Pi extension — no build step required. Pi loads `.ts` files directly.

## License

MIT

## Author

Ion (Nalyk) Calmîș <dev.ungheni@gmail.com>
