import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import readXlsxFile, { readSheetNames } from "read-excel-file/node";
import type { Row } from "read-excel-file/node";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { ColumnSummary, ColumnType, FileRecord, SheetSummary, TableSummary } from "./types.js";
import { byGroupOrder, countSeverity, extOf, nowIso, sha1 } from "./utils.js";
import { isPathInsideRoot } from "./security.js";

const require = createRequire(import.meta.url);

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_SCAN_FILES = 400;
const MAX_DEPTH = 6;
const MAX_XLSX_SHEETS = 12;

function shouldSkipName(name: string): boolean {
  if (name === ".git" || name === "node_modules") return true;
  if (name.startsWith(".")) return true;
  return false;
}

function detectKind(filePath: string): FileRecord["kind"] | null {
  const ext = extOf(filePath);
  if (ext === ".csv") return "csv";
  if (ext === ".tsv") return "tsv";
  if (ext === ".xlsx") return "xlsx";
  if (ext === ".json") return "json";
  if (ext === ".jsonl" || ext === ".ndjson") return "jsonl";
  if (ext === ".db" || ext === ".sqlite" || ext === ".sqlite3") return "sqlite";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (ext === ".txt") return "text";
  if (ext === ".log") return "log";
  if (ext === ".pdf") return "pdf";
  return null;
}

function groupFor(kind: FileRecord["kind"]): FileRecord["group"] {
  if (kind === "csv" || kind === "tsv" || kind === "xlsx" || kind === "json" || kind === "jsonl") return "tabular";
  if (kind === "sqlite") return "databases";
  return "documents";
}

function inferType(values: Array<string | number | boolean | null>): ColumnType {
  let numCount = 0;
  let dateCount = 0;
  let boolCount = 0;
  let checked = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    checked += 1;
    if (typeof v === "boolean") {
      boolCount += 1;
      continue;
    }
    const s = String(v).trim();
    if (/^(true|false)$/i.test(s)) {
      boolCount += 1;
      continue;
    }
    const cleaned = s.replace(/[$,€£]/g, "");
    if (cleaned !== "" && !Number.isNaN(Number(cleaned))) {
      numCount += 1;
    }
    const t = Date.parse(s);
    if (!Number.isNaN(t) && /[-/T:]/.test(s)) {
      dateCount += 1;
    }
  }
  if (checked === 0) return "text";
  if (boolCount / checked >= 0.8) return "boolean";
  if (dateCount / checked >= 0.6) return "date";
  if (numCount / checked >= 0.7) {
    const allCurrency = values.some((v) => typeof v === "string" && /[$€£]/.test(v));
    return allCurrency ? "currency" : "number";
  }
  const unique = new Set(values.filter((v) => v !== null && v !== "").map((v) => String(v)));
  if (unique.size > 0 && unique.size <= Math.max(8, Math.floor(checked * 0.3))) return "category";
  return "text";
}

function summarizeTable(rows: Array<Record<string, unknown>>): TableSummary {
  if (rows.length === 0) {
    return { columns: [], rowCount: 0, previewRows: [] };
  }
  const keys = Object.keys(rows[0] as Record<string, unknown>);
  const columns: ColumnSummary[] = keys.map((name) => {
    const rawValues = rows.map((r) => {
      const v = r[name];
      if (v === null || v === undefined || v === "") return null;
      if (typeof v === "number" || typeof v === "boolean") return v;
      return String(v);
    });
    const type = inferType(rawValues);
    const nullCount = rawValues.filter((v) => v === null).length;
    const summary: ColumnSummary = { name, type, nullCount };
    if (type === "number" || type === "currency") {
      const nums = rawValues
        .map((v) => (v === null ? null : Number(String(v).replace(/[$,€£]/g, ""))))
        .filter((v): v is number => v !== null && !Number.isNaN(v));
      if (nums.length > 0) {
        summary.min = Math.min(...nums);
        summary.max = Math.max(...nums);
        summary.sum = nums.reduce((a, b) => a + b, 0);
        summary.avg = summary.sum / nums.length;
      }
    }
    if (type === "category" || type === "text") {
      const freq = new Map<string, number>();
      for (const v of rawValues) {
        if (v === null) continue;
        const key = String(v);
        freq.set(key, (freq.get(key) || 0) + 1);
      }
      const top = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, count]) => ({ value, count }));
      summary.topCategories = top;
    }
    return summary;
  });
  const previewRows = rows.slice(0, 50).map((r) => {
    const out: Record<string, string | number | boolean | null> = {};
    for (const k of keys) {
      const v = r[k];
      if (v === null || v === undefined) out[k] = null;
      else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
      else out[k] = String(v);
    }
    return out;
  });
  return { columns, rowCount: rows.length, previewRows };
}

function parseJsonRows(content: string): Array<Record<string, unknown>> {
  const parsed = JSON.parse(content);
  if (Array.isArray(parsed)) {
    return parsed.filter((v) => typeof v === "object" && v !== null) as Array<Record<string, unknown>>;
  }
  if (typeof parsed === "object" && parsed !== null) {
    return [parsed as Record<string, unknown>];
  }
  return [];
}

function parseJsonlRows(content: string): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        rows.push(parsed as Record<string, unknown>);
      }
    } catch {
      continue;
    }
  }
  return rows;
}

function xlsxRowsToRecords(rows: Row[]): Array<Record<string, unknown>> {
  if (rows.length === 0) return [];
  const headerRow = rows[0] ?? [];
  const baseHeaders = headerRow.map((cell, index) => {
    const label = cell === null || cell === undefined ? "" : String(cell).trim();
    return label || `Column ${index + 1}`;
  });
  const seen = new Map<string, number>();
  const headers = baseHeaders.map((name) => {
    const count = (seen.get(name) || 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
  const records: Array<Record<string, unknown>> = [];
  for (const row of rows.slice(1)) {
    if (!row.some((cell) => cell !== null && cell !== undefined && cell !== "")) continue;
    const record: Record<string, unknown> = {};
    headers.forEach((name, index) => {
      record[name] = row[index] ?? null;
    });
    records.push(record);
  }
  return records;
}

async function readXlsxSheets(absPath: string): Promise<SheetSummary[]> {
  const names = await readSheetNames(absPath);
  const sheets: SheetSummary[] = [];
  for (const name of names.slice(0, MAX_XLSX_SHEETS)) {
    try {
      const rows = await readXlsxFile(absPath, { sheet: name });
      sheets.push({ name, table: summarizeTable(xlsxRowsToRecords(rows)) });
    } catch {
      continue;
    }
  }
  return sheets;
}

async function buildFileRecord(root: string, absPath: string): Promise<FileRecord | null> {
  const relPath = path.relative(root, absPath).replace(/\\/g, "/");
  const st = fs.statSync(absPath);
  if (!st.isFile()) return null;
  if (st.size > MAX_FILE_BYTES) return null;
  const kind = detectKind(absPath);
  if (!kind) return null;
  const id = sha1(`${root}::${relPath}`);
  const base: FileRecord = {
    id,
    root,
    relPath,
    absPath,
    name: path.basename(absPath),
    ext: extOf(absPath),
    group: groupFor(kind),
    sizeBytes: st.size,
    modifiedAt: st.mtime.toISOString(),
    kind
  };

  if (kind === "csv" || kind === "tsv") {
    const content = fs.readFileSync(absPath, "utf8");
    const parsed = Papa.parse<Record<string, unknown>>(content, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false
    });
    const rows = (parsed.data || []).filter((r) => r && typeof r === "object");
    base.table = summarizeTable(rows);
    return base;
  }

  if (kind === "xlsx") {
    try {
      const sheets = await readXlsxSheets(absPath);
      if (sheets.length === 0) return null;
      base.sheets = sheets;
      const preview = sheets.find((sheet) => sheet.table.rowCount > 0) ?? sheets[0];
      if (preview) base.table = preview.table;
    } catch {
      return null;
    }
    return base;
  }

  if (kind === "json") {
    const content = fs.readFileSync(absPath, "utf8");
    try {
      const rows = parseJsonRows(content);
      if (rows.length > 0) {
        base.table = summarizeTable(rows);
      } else {
        base.document = {
          text: content.slice(0, 200000),
          wordCount: content.split(/\s+/).filter(Boolean).length,
          severityCounts: countSeverity(content)
        };
      }
    } catch {
      base.document = {
        text: content.slice(0, 200000),
        wordCount: content.split(/\s+/).filter(Boolean).length,
        severityCounts: countSeverity(content)
      };
    }
    return base;
  }

  if (kind === "jsonl") {
    const content = fs.readFileSync(absPath, "utf8");
    const rows = parseJsonlRows(content);
    base.table = summarizeTable(rows);
    return base;
  }

  if (kind === "sqlite") {
    try {
      const db = new DatabaseSync(absPath, { readOnly: true });
      const tableRows = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 20")
        .all() as Array<{ name: string }>;
      const tables = tableRows.map((t) => {
        const cols = db
          .prepare("PRAGMA table_info(" + JSON.stringify(t.name).slice(1, -1).replace(/'/g, "''") + ")")
          .all() as Array<{
          name: string;
          type: string;
        }>;
        const safeName = t.name.replace(/"/g, "\"\"");
        const countRow = db.prepare('SELECT COUNT(*) as c FROM "' + safeName + '"').get() as { c: number } | undefined;
        const rows = db
          .prepare('SELECT * FROM "' + safeName + '" LIMIT 50')
          .all() as Array<Record<string, string | number | boolean | null>>;
        return {
          name: t.name,
          rowCount: Number(countRow?.c || 0),
          columns: cols.map((c) => ({ name: c.name, type: c.type || "unknown" })),
          previewRows: rows
        };
      });
      db.close();
      base.sqlite = { tables };
    } catch {
      return null;
    }
    return base;
  }

  if (kind === "pdf") {
    try {
      const pdfParse = require("pdf-parse") as (buf: Buffer) => Promise<{ text: string }>;
      const buf = fs.readFileSync(absPath);
      const parsed = await pdfParse(buf);
      const text = (parsed.text || "").slice(0, 300000);
      base.document = {
        text,
        wordCount: text.split(/\s+/).filter(Boolean).length,
        severityCounts: countSeverity(text)
      };
    } catch {
      const text = fs.readFileSync(absPath, "utf8").slice(0, 200000);
      base.document = {
        text,
        wordCount: text.split(/\s+/).filter(Boolean).length,
        severityCounts: countSeverity(text)
      };
    }
    return base;
  }

  const content = fs.readFileSync(absPath, "utf8");
  base.document = {
    text: content.slice(0, 300000),
    wordCount: content.split(/\s+/).filter(Boolean).length,
    severityCounts: countSeverity(content)
  };
  return base;
}

function walk(root: string, dir: string, depth: number, out: string[], rootResolved: string): void {
  if (depth > MAX_DEPTH) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_SCAN_FILES) return;
    if (shouldSkipName(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    let realAbs = abs;
    try {
      realAbs = fs.realpathSync(abs);
    } catch {
      continue;
    }
    if (!isPathInsideRoot(rootResolved, realAbs)) continue;
    if (entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      walk(root, realAbs, depth + 1, out, rootResolved);
      continue;
    }
    if (!entry.isFile()) continue;
    const kind = detectKind(realAbs);
    if (!kind) continue;
    try {
      const st = fs.statSync(realAbs);
      if (st.size > MAX_FILE_BYTES) continue;
    } catch {
      continue;
    }
    out.push(realAbs);
  }
}

export async function scanRoot(rootInput: string): Promise<{ root: string; files: FileRecord[]; scannedAt: string }> {
  const root = path.resolve(rootInput);
  const realRoot = fs.realpathSync(root);
  const filesAbs: string[] = [];
  walk(root, realRoot, 0, filesAbs, realRoot);
  const records: FileRecord[] = [];
  for (const abs of filesAbs) {
    try {
      const rec = await buildFileRecord(realRoot, abs);
      if (rec) records.push(rec);
    } catch {
      continue;
    }
  }
  records.sort(byGroupOrder);
  return { root: realRoot, files: records, scannedAt: nowIso() };
}
