import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FileRecord } from "./types.js";
import { buildOverview } from "./overview.js";
import { isPathInsideRoot, safeResolve } from "./security.js";
import { packageVersion, recordCountOf } from "./utils.js";

export interface McpContext {
  root: string;
  files: FileRecord[];
}

function textResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }]
  };
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }]
  };
}

function matches(value: unknown, query: string): boolean {
  return JSON.stringify(value).toLowerCase().includes(query);
}

export async function startMcpServer(ctx: McpContext): Promise<void> {
  const server = new McpServer({ name: "dirglance", version: packageVersion() });

  server.registerTool(
    "dirglance_overview",
    {
      title: "DirGlance overview",
      description:
        "Summarize the scanned directory: file counts by group, total size, total records, anomaly and error counts, and detected numeric or chart summaries.",
      annotations: { readOnlyHint: true }
    },
    async () => textResult(buildOverview(ctx))
  );

  server.registerTool(
    "dirglance_list_files",
    {
      title: "DirGlance list files",
      description:
        "List indexed CSV, Excel, JSON, SQLite, PDF, Markdown, and log files with their relative paths, types, groups, sizes, modification times, and record counts.",
      annotations: { readOnlyHint: true }
    },
    async () => {
      const files = ctx.files.map((file) => ({
        relPath: file.relPath,
        name: file.name,
        type: file.kind,
        group: file.group,
        sizeBytes: file.sizeBytes,
        modifiedAt: file.modifiedAt,
        recordCount: recordCountOf(file)
      }));
      return textResult({ root: ctx.root, fileCount: files.length, files });
    }
  );

  server.registerTool(
    "dirglance_inspect_file",
    {
      title: "DirGlance inspect file",
      description:
        "Inspect one indexed file by relative path. Returns table columns, statistics, and rows for tabular, Excel, and SQLite files, or matching lines and snippets for documents and logs. Rel paths are strictly confined to the scanned root.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        relPath: z.string().min(1).describe("Indexed file path relative to the scanned root."),
        query: z.string().optional().describe("Case-insensitive filter for rows or document lines.")
      }
    },
    async ({ relPath, query }) => {
      const resolved = safeResolve(ctx.root, relPath);
      if (!isPathInsideRoot(ctx.root, resolved)) {
        return errorResult("Path traversal blocked.");
      }
      const normalized = path.relative(ctx.root, resolved).split(path.sep).join("/");
      const file = ctx.files.find((candidate) => candidate.relPath === normalized);
      if (!file) {
        return errorResult(`File is not indexed: ${relPath}`);
      }
      const needle = (query || "").trim().toLowerCase();
      const base = {
        relPath: file.relPath,
        name: file.name,
        type: file.kind,
        group: file.group,
        sizeBytes: file.sizeBytes,
        modifiedAt: file.modifiedAt,
        recordCount: recordCountOf(file)
      };
      if (file.sheets) {
        const sheets = file.sheets.map((sheet) => {
          const rows = needle
            ? sheet.table.previewRows.filter((row) => matches(row, needle)).slice(0, 50)
            : sheet.table.previewRows.slice(0, 50);
          return {
            name: sheet.name,
            rowCount: sheet.table.rowCount,
            matchedRows: rows.length,
            columns: sheet.table.columns,
            rows
          };
        });
        return textResult({
          ...base,
          statistics: {
            sheetCount: sheets.length,
            rowCount: file.sheets.reduce((total, sheet) => total + sheet.table.rowCount, 0)
          },
          sheets
        });
      }
      if (file.table) {
        const rows = needle
          ? file.table.previewRows.filter((row) => matches(row, needle)).slice(0, 100)
          : file.table.previewRows.slice(0, 100);
        return textResult({
          ...base,
          statistics: { rowCount: file.table.rowCount, matchedRows: rows.length, columns: file.table.columns },
          rows
        });
      }
      if (file.sqlite) {
        const tables = file.sqlite.tables.map((table) => {
          const rows = needle
            ? table.previewRows.filter((row) => matches(row, needle)).slice(0, 50)
            : table.previewRows.slice(0, 50);
          return {
            name: table.name,
            rowCount: table.rowCount,
            columns: table.columns,
            matchedRows: rows.length,
            rows
          };
        });
        return textResult({ ...base, statistics: { tableCount: tables.length }, tables });
      }
      if (file.document) {
        const lines = file.document.text.split(/\r?\n/);
        const selected = needle
          ? lines
              .map((line, index) => ({ line: index + 1, text: line.trim(), match: line.toLowerCase().includes(needle) }))
              .filter((entry) => entry.match)
              .slice(0, 100)
          : lines
              .slice(0, 100)
              .map((line, index) => ({ line: index + 1, text: line.trim(), match: false }));
        return textResult({
          ...base,
          statistics: {
            wordCount: file.document.wordCount,
            totalLines: lines.length,
            matchedLines: selected.length,
            severityCounts: file.document.severityCounts
          },
          lines: selected
        });
      }
      return textResult(base);
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  const shutdown = () => {
    void server.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
