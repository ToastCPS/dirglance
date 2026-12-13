import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { URL, fileURLToPath } from "node:url";
import { FileRecord, SearchHit } from "./types.js";
import { escapeHtml, formatBytes, recordCountOf, tokenize } from "./utils.js";
import { safeResolve } from "./security.js";
import { buildOverview } from "./overview.js";
import { scanRoot } from "./scanner.js";
import { watchRoot } from "./watcher.js";

const webIndexUrl = new URL("./web/index.html", import.meta.url);
const assetsBase = fileURLToPath(new URL("../assets/", import.meta.url));

export interface ServerContext {
  root: string;
  files: FileRecord[];
  token: string;
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(payload);
}

function isAuthorized(req: http.IncomingMessage, ctx: ServerContext): boolean {
  const auth = req.headers["authorization"];
  if (typeof auth === "string" && auth === `Bearer ${ctx.token}`) return true;
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const token = url.searchParams.get("token");
  if (token && token === ctx.token) return true;
  return false;
}

function searchFiles(ctx: ServerContext, q: string): SearchHit[] {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const f of ctx.files) {
    const hayParts: string[] = [f.name, f.relPath];
    if (f.table) {
      for (const row of f.table.previewRows.slice(0, 200)) {
        hayParts.push(JSON.stringify(row));
      }
    }
    if (f.document) {
      hayParts.push(f.document.text.slice(0, 20000));
    }
    if (f.sqlite) {
      for (const t of f.sqlite.tables) {
        hayParts.push(t.name);
        hayParts.push(JSON.stringify(t.previewRows.slice(0, 50)));
      }
    }
    const hay = hayParts.join("\n").toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (hay.includes(term)) score += 1;
    }
    if (score === 0) continue;
    const idx = hay.indexOf(query) >= 0 ? hay.indexOf(query) : hay.indexOf(terms[0] || "");
    const start = Math.max(0, idx - 60);
    const end = Math.min(hay.length, idx + 120);
    const snippet = hayParts.join(" ").slice(start, end).replace(/\s+/g, " ").trim();
    hits.push({
      fileId: f.id,
      relPath: f.relPath,
      kind: f.kind,
      group: f.group,
      snippet,
      score
    });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, 30);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

export function createServer(ctx: ServerContext): http.Server {
  const clients = new Set<http.ServerResponse>();
  let rescanning = false;
  let rescanQueued = false;

  const broadcastReload = (): void => {
    const payload = `event: reload\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`;
    for (const client of clients) {
      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  };

  const rescan = async (): Promise<void> => {
    if (rescanning) {
      rescanQueued = true;
      return;
    }
    rescanning = true;
    try {
      const scanned = await scanRoot(ctx.root);
      ctx.files = scanned.files;
      broadcastReload();
    } catch {
    } finally {
      rescanning = false;
      if (rescanQueued) {
        rescanQueued = false;
        void rescan();
      }
    }
  };

  const stopWatcher = watchRoot({
    root: ctx.root,
    onChange: () => {
      void rescan();
    }
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (pathname === "/" || pathname === "/index.html") {
        if (!fs.existsSync(webIndexUrl)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("UI not built");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(fs.readFileSync(webIndexUrl, "utf8"));
        return;
      }

      if (pathname.startsWith("/assets/")) {
        const assetRel = pathname.replace(/^\/assets\//, "");
        const assetPath = path.resolve(assetsBase, assetRel);
        if (!assetPath.startsWith(assetsBase)) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Forbidden");
          return;
        }
        if (!fs.existsSync(assetPath)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        const ext = path.extname(assetPath).toLowerCase();
        const contentType = ext === ".svg" ? "image/svg+xml" : "application/octet-stream";
        res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
        res.end(fs.readFileSync(assetPath));
        return;
      }

      if (pathname.startsWith("/api/")) {
        if (!isAuthorized(req, ctx)) {
          json(res, 401, { error: "Unauthorized" });
          return;
        }

        if (pathname === "/api/events" && req.method === "GET") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no"
          });
          res.write("retry: 3000\n\n");
          res.write(`event: ready\ndata: ${JSON.stringify({ root: ctx.root })}\n\n`);
          clients.add(res);
          const ping = setInterval(() => {
            try {
              res.write(": ping\n\n");
            } catch {
              clearInterval(ping);
              clients.delete(res);
            }
          }, 15000);
          const cleanup = (): void => {
            clearInterval(ping);
            clients.delete(res);
          };
          req.on("close", cleanup);
          res.on("close", cleanup);
          return;
        }

        if (pathname === "/api/overview" && req.method === "GET") {
          json(res, 200, buildOverview(ctx));
          return;
        }

        if (pathname === "/api/files" && req.method === "GET") {
          const files = ctx.files.map((f) => ({
            id: f.id,
            relPath: f.relPath,
            name: f.name,
            group: f.group,
            kind: f.kind,
            sizeBytes: f.sizeBytes,
            modifiedAt: f.modifiedAt,
            records: recordCountOf(f)
          }));
          json(res, 200, { files });
          return;
        }
        if (pathname.startsWith("/api/file/") && req.method === "GET") {
          const id = pathname.replace("/api/file/", "");
          const file = ctx.files.find((f) => f.id === id);
          if (!file) {
            json(res, 404, { error: "File not found" });
            return;
          }
          json(res, 200, file);
          return;
        }

        if (pathname === "/api/search" && req.method === "GET") {
          const q = url.searchParams.get("q") || "";
          const hits = searchFiles(ctx, q);
          json(res, 200, { hits });
          return;
        }

        if (pathname === "/api/chat" && req.method === "POST") {
          const body = await readJsonBody(req);
          const message = typeof body.message === "string" ? body.message.trim() : "";
          const fileId = typeof body.fileId === "string" ? body.fileId : "";
          if (!message) {
            json(res, 400, { error: "message is required" });
            return;
          }
          const overview = buildOverview(ctx);
          const focus = fileId ? ctx.files.find((f) => f.id === fileId) : undefined;
          const contextParts = [
            `Root: ${overview.root}`,
            `Files: ${overview.fileCount}, total records: ${overview.totalRecords}, anomalies/warnings: ${overview.anomalyCount}`,
            focus ? `Focus file: ${focus.relPath} (${focus.kind})` : "Focus file: none"
          ];
          if (focus?.document?.text) {
            contextParts.push(`Focus excerpt: ${focus.document.text.slice(0, 1200).replace(/\s+/g, " ")}`);
          }
          if (focus?.table) {
            contextParts.push(`Focus table columns: ${focus.table.columns.map((c) => c.name).join(", ")}`);
          }
          const prompt = `You are a helpful local data assistant. Use only the provided context.\n\nContext:\n${contextParts.join("\n")}\n\nQuestion: ${message}\n\nAnswer clearly and concisely.`;
          try {
            const resp = await fetch("http://127.0.0.1:11434/api/generate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ model: "llama3.1", prompt, stream: false })
            });
            if (!resp.ok) {
              json(res, 200, {
                answer: "Ollama is reachable but returned an error. Ensure a local model is installed (for example: ollama pull llama3.1).",
                source: "fallback"
              });
              return;
            }
            const data = (await resp.json()) as { response?: string };
            json(res, 200, { answer: data.response || "No response from Ollama.", source: "ollama" });
          } catch {
            json(res, 200, {
              answer: "Ollama is not running. Start it locally at http://127.0.0.1:11434 to enable AI chat.",
              source: "offline"
            });
          }
          return;
        }

        json(res, 404, { error: "Not found" });
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch {
      json(res, 500, { error: "Internal server error" });
    }
  });

  server.on("close", () => {
    stopWatcher();
    for (const client of clients) {
      try {
        client.end();
      } catch {
      }
    }
    clients.clear();
  });

  return server;
}
