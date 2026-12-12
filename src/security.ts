import fs from "node:fs";
import path from "node:path";

export function resolveSafeRoot(inputPath: string): string {
  const resolved = path.resolve(inputPath);
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error("Target path must be a directory.");
  }
  return resolved;
}

export function isPathInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  if (!rel) return true;
  if (rel.startsWith("..")) return false;
  if (path.isAbsolute(rel)) return false;
  return true;
}

export function safeResolve(root: string, relPath: string): string {
  const decoded = decodeURIComponent(relPath);
  const normalized = decoded.replace(/\\/g, "/");
  const resolved = path.resolve(root, normalized);
  if (!isPathInsideRoot(root, resolved)) {
    throw new Error("Path traversal blocked.");
  }
  return resolved;
}
