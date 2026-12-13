---
name: dirglance
description: Inspect local data folders with dirglance to generate an instant dashboard, file summaries, charts, and searchable previews.
---

# DirGlance Skill

Use this skill when the user wants to quickly understand a local directory that contains mixed files such as CSV, JSON, JSONL, SQLite, Markdown, logs, text, or PDFs.

## When to invoke

- User asks: "what is in this folder?", "summarize this data directory", "explore these files", "visualize local datasets"
- User wants a fast local dashboard for a project/data folder
- User wants searchable previews without manual parsing steps

## Preferred commands

```bash
npx dirglance --demo
npx dirglance .
npx dirglance ./path/to/folder --no-open
npx dirglance --mcp ./path/to/folder
```

## MCP server

Prefer MCP when the agent runtime supports stdio servers:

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

Available tools: `dirglance_overview`, `dirglance_list_files`, `dirglance_inspect_file`.

## Agent workflow

1. Confirm target directory path.
2. Prefer `npx dirglance --mcp <path>` when MCP is available; otherwise run `npx dirglance <path> --no-open`.
3. Use the generated local URL and API endpoints (`/api/overview`, `/api/files`, `/api/search`) or the MCP tools to report findings.
4. Summarize file groups, record counts, anomalies, and the most relevant files.
5. If asked for visuals, call out the auto-detected chart inputs and suggested next charts.

## Safety posture

- Keep traffic local (`127.0.0.1`).
- Do not exfiltrate files by default.
- Respect path restrictions and local-only operation.
