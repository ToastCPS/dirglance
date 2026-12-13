import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FileRecord } from "./types.js";

export function sha1(input: string): string {
  return crypto.createHash("sha1").update(input).digest("hex");
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

export function extOf(filePath: string): string {
  return path.extname(filePath).toLowerCase();
}

export function packageVersion(): string {
  const pkgPath = fileURLToPath(new URL("../package.json", import.meta.url));
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version: string };
  return pkg.version;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function countSeverity(text: string): { error: number; warn: number; info: number } {
  const upper = text.toUpperCase();
  const error = (upper.match(/\bERROR\b/g) || []).length;
  const warn = (upper.match(/\bWARN(?:ING)?\b/g) || []).length;
  const info = (upper.match(/\bINFO\b/g) || []).length;
  return { error, warn, info };
}

export function recordCountOf(file: FileRecord): number {
  if (file.sheets) return file.sheets.reduce((total, sheet) => total + sheet.table.rowCount, 0);
  if (file.sqlite) return file.sqlite.tables.reduce((total, table) => total + table.rowCount, 0);
  return file.table?.rowCount ?? 0;
}

export function byGroupOrder(a: FileRecord, b: FileRecord): number {
  const order: Record<FileRecord["group"], number> = {
    tabular: 0,
    databases: 1,
    documents: 2,
  };
  if (order[a.group] !== order[b.group]) return order[a.group] - order[b.group];
  return a.relPath.localeCompare(b.relPath);
}
