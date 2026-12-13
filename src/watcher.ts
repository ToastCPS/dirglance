import fs from "node:fs";
import path from "node:path";

export interface WatchRootOptions {
  root: string;
  debounceMs?: number;
  onChange: () => void;
}

function isIgnored(relPath: string): boolean {
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  return parts.some((part) => part === ".git" || part === "node_modules" || part.startsWith("."));
}

function relativeName(root: string, filename: string | null): string | null {
  if (!filename) return null;
  const abs = path.isAbsolute(filename) ? filename : path.join(root, filename);
  return path.relative(root, abs);
}

export function watchRoot(options: WatchRootOptions): () => void {
  const { root, onChange } = options;
  const debounceMs = options.debounceMs ?? 400;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: fs.FSWatcher | null = null;

  const trigger = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, debounceMs);
  };

  const handle = (_eventType: string, filename: string | null): void => {
    const rel = relativeName(root, filename);
    if (rel && isIgnored(rel)) return;
    trigger();
  };

  const attach = (watchPath: string, recursive: boolean): fs.FSWatcher | null => {
    try {
      const instance = fs.watch(watchPath, { recursive }, handle);
      instance.on("error", () => {});
      return instance;
    } catch {
      return null;
    }
  };

  watcher = attach(root, true);
  if (!watcher) watcher = attach(root, false);

  return () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (watcher) {
      watcher.close();
      watcher = null;
    }
  };
}
