#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import crypto from "node:crypto";
import open from "open";
import { scanRoot } from "./scanner.js";
import { createServer } from "./server.js";
import { generateDemoDir } from "./demo.js";
import { formatBytes, packageVersion } from "./utils.js";
import { startMcpServer } from "./mcp.js";

type Args = {
  target: string;
  demo: boolean;
  port: number;
  noOpen: boolean;
  mcp: boolean;
  help: boolean;
  version: boolean;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    target: ".",
    demo: false,
    port: 4310,
    noOpen: false,
    mcp: false,
    help: false,
    version: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === undefined) continue;
    if (a === "--demo") args.demo = true;
    else if (a === "--no-open") args.noOpen = true;
    else if (a === "--mcp") args.mcp = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--version" || a === "-v") args.version = true;
    else if (a === "--port") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Invalid --port value.");
      }
      const v = Number(next);
      if (!Number.isFinite(v) || v <= 0 || v > 65535) {
        throw new Error("Invalid --port value.");
      }
      args.port = Math.floor(v);
      i += 1;
    } else if (!a.startsWith("-")) {
      args.target = a;
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return args;
}

function printHelp(): void {
  const text = [
    "DirGlance - turn a local directory into an interactive dashboard",
    "",
    "Usage:",
    "  npx dirglance [target-dir] [options]",
    "",
    "Options:",
    "  --demo           Use an in-memory generated sample dataset",
    "  --mcp            Run a read-only stdio MCP server instead of the web UI",
    "  --port <number>  Preferred port (default: 4310, auto-increments if busy)",
    "  --no-open        Do not open the browser automatically",
    "  --help, -h       Show help",
    "  --version, -v    Show version"
  ].join("\n");
  console.log(text);
}

function printVersion(): void {
  console.log(packageVersion());
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, "127.0.0.1");
  });
}

async function findPort(preferred: number): Promise<number> {
  for (let i = 0; i < 50; i += 1) {
    const port = preferred + i;
    if (await canListen(port)) return port;
  }
  throw new Error("No available port found.");
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (args.version) {
    printVersion();
    return;
  }

  let root = path.resolve(args.target);
  if (args.demo) {
    const demoRoot = generateDemoDir(path.join(os.tmpdir(), "dirglance"));
    root = demoRoot;
  }

  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error("Target directory does not exist.");
  }

  const scanned = await scanRoot(root);
  if (args.mcp) {
    await startMcpServer({ root: scanned.root, files: scanned.files });
    return;
  }
  const port = await findPort(args.port);
  const token = crypto.randomBytes(24).toString("hex");
  const ctx = {
    root: scanned.root,
    files: scanned.files,
    token
  };
  const server = createServer(ctx);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });

  const url = `http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`;
  const totalBytes = scanned.files.reduce((a, f) => a + f.sizeBytes, 0);
  console.log(`DirGlance v${packageVersion()}`);
  console.log(`Local URL: ${url}`);
  console.log(`Root: ${scanned.root}`);
  console.log(`Files scanned: ${scanned.files.length}`);
  console.log(`Total size: ${formatBytes(totalBytes)}`);
  console.log("Press Ctrl+C to stop.");

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (!args.noOpen) {
    try {
      await open(url);
    } catch {
      console.log("Could not open browser automatically.");
    }
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`dirglance: ${message}`);
  process.exit(1);
});
