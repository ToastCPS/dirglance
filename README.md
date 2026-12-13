<p align="center">
  <img src="assets/logo.svg" alt="DirGlance logo" width="88" height="88" />
</p>

<h1 align="center">DirGlance</h1>

<p align="center">Turn any local directory into a fast, interactive dashboard in seconds.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dirglance"><img alt="npm version" src="https://img.shields.io/npm/v/dirglance?color=10B981&label=npm&style=flat-square" /></a>
  <a href="https://github.com/ToastCPS/dirglance"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ToastCPS/dirglance?color=06B6D4&style=flat-square" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-10B981?style=flat-square" /></a>
  <a href="https://glama.ai/mcp/servers/ToastCPS/dirglance"><img alt="dirglance MCP server" src="https://glama.ai/mcp/servers/ToastCPS/dirglance/badges/score.svg" /></a>
</p>

![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-1E293B?style=flat-square)

<p align="center">
  <img src="assets/hero-card.svg" alt="DirGlance hero card" width="100%" />
</p>

## Quickstart

```bash
npx dirglance --demo
```

Point DirGlance at any local folder:

```bash
npx dirglance ./your-folder
```

Common flags:

```bash
npx dirglance ./your-folder --port 4400 --no-open
```

<p align="center">
  <img src="assets/architecture-card.svg" alt="DirGlance local-first architecture" width="100%" />
</p>

## Live Reload

The web dashboard watches the scanned folder and refreshes automatically when files are added, changed, or removed. Updates are debounced at 400 ms and streamed over `/api/events` (SSE), and the sidebar shows a green **Live** pulse. Watching skips `.git`, `node_modules`, and hidden files.

## MCP Server

Run DirGlance as a read-only stdio Model Context Protocol server for coding agents:

```bash
npx dirglance --mcp ./your-folder
```

Tools exposed: `dirglance_overview`, `dirglance_list_files`, and `dirglance_inspect_file` (strictly root-jailed). All diagnostics go to stderr, keeping stdout clean for the MCP transport.

Claude Code and Cursor (`.mcp.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "dirglance": {
      "command": "npx",
      "args": ["-y", "dirglance", "--mcp", "./your-folder"]
    }
  }
}
```

OpenCode (`opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "dirglance": {
      "type": "local",
      "command": ["npx", "-y", "dirglance", "--mcp", "./your-folder"],
      "enabled": true
    }
  }
}
```

## Project signals

<p align="center">
  <img src="assets/stars-chart.svg" alt="DirGlance stars and downloads" width="100%" />
</p>

## Supported Formats

| Category | Formats | What you get |
| --- | --- | --- |
| Tabular | CSV, TSV, JSON, JSONL, Excel (`.xlsx`) | Schema inference, sheet previews, numeric summaries, chart hints |
| Databases | SQLite (`.db`, `.sqlite`, `.sqlite3`) | Read-only table previews and row counts |
| Documents & logs | Markdown, TXT, LOG, PDF | Extracted text, search snippets, log severity highlights |
| Live reload | Watched folder (SSE) | Debounced refresh when files are added, changed, or removed; skips `.git`, `node_modules`, and hidden files |

## Security & Privacy

| Guarantee | Details |
| --- | --- |
| Loopback only | HTTP server binds to `127.0.0.1` |
| Per-session auth | Random token required for API/UI access |
| Path safety | Requests are resolved and validated inside the selected root |
| Safe defaults | Skips symlink escapes, `.git`, `node_modules`, and hidden dotfiles |
| No external egress by default | Your files stay local unless you explicitly use local Ollama |

## AI Agents

DirGlance ships with `SKILL.md` at the repo root for agent runtimes that support skills. Use it to standardize how agents launch DirGlance, inspect `/api/overview` and `/api/files`, and summarize findings. Agents with MCP support can instead use `npx dirglance --mcp ./your-folder` for the same read-only summaries over stdio.

## License

MIT. See [LICENSE](LICENSE).