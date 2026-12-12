import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export function generateDemoDir(baseDir: string): string {
  const demoRoot = path.join(baseDir, "dirglance-demo");
  if (fs.existsSync(demoRoot)) {
    fs.rmSync(demoRoot, { recursive: true, force: true });
  }
  fs.mkdirSync(path.join(demoRoot, "data"), { recursive: true });
  fs.mkdirSync(path.join(demoRoot, "logs"), { recursive: true });
  fs.mkdirSync(path.join(demoRoot, "notes"), { recursive: true });

  const csv = [
    "date,region,product,mrr,customers,churned",
    "2026-01-01,NA,Starter,12000,120,2",
    "2026-01-01,EU,Pro,24000,80,1",
    "2026-02-01,NA,Starter,13500,132,3",
    "2026-02-01,EU,Pro,26500,88,2",
    "2026-03-01,NA,Starter,14200,140,1",
    "2026-03-01,EU,Pro,28900,95,2",
    "2026-04-01,NA,Starter,15100,150,2",
    "2026-04-01,EU,Pro,31200,102,1"
  ].join("\n");
  fs.writeFileSync(path.join(demoRoot, "data", "saas-revenue-2026.csv"), csv, "utf8");

  const json = {
    month: "2026-04",
    segments: [
      { name: "SMB", score: 78, nps: 42 },
      { name: "Mid-Market", score: 84, nps: 51 },
      { name: "Enterprise", score: 91, nps: 63 }
    ]
  };
  fs.writeFileSync(path.join(demoRoot, "data", "customer-feedback.json"), JSON.stringify(json, null, 2), "utf8");

  const jsonl = [
    { event: "signup", user_id: "u_1001", plan: "starter", ts: "2026-04-01T10:00:00Z" },
    { event: "upgrade", user_id: "u_1002", plan: "pro", ts: "2026-04-01T11:15:00Z" },
    { event: "cancel", user_id: "u_0994", plan: "starter", ts: "2026-04-02T09:30:00Z" }
  ]
    .map((r) => JSON.stringify(r))
    .join("\n");
  fs.writeFileSync(path.join(demoRoot, "data", "events.jsonl"), jsonl, "utf8");

  const logs = [
    "2026-04-10T08:00:01Z INFO api started on :4310",
    "2026-04-10T08:02:11Z WARN slow query detected in /api/search (420ms)",
    "2026-04-10T08:05:44Z ERROR failed to parse upload file row=42",
    "2026-04-10T08:07:02Z INFO job completed: nightly-index",
    "2026-04-10T08:09:19Z ERROR upstream timeout calling billing"
  ].join("\n");
  fs.writeFileSync(path.join(demoRoot, "logs", "server.log"), logs, "utf8");

  const md = `# Dirglance Demo Notes\n\nThis folder is generated for quick testing.\n\n- Revenue is trending up in 2026.\n- Watch for intermittent billing timeouts.\n- Search should index this markdown content.\n`;
  fs.writeFileSync(path.join(demoRoot, "notes", "overview.md"), md, "utf8");

  const dbPath = path.join(demoRoot, "data", "invoices.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(
    "CREATE TABLE invoices (id INTEGER PRIMARY KEY, issued_at TEXT, customer TEXT, amount REAL, status TEXT);"
  );
  const stmt = db.prepare("INSERT INTO invoices (issued_at, customer, amount, status) VALUES (?, ?, ?, ?)");
  stmt.run("2026-03-01", "Acme Co", 1299.5, "paid");
  stmt.run("2026-03-15", "Northwind", 899.0, "paid");
  stmt.run("2026-04-01", "Globex", 2499.99, "open");
  stmt.run("2026-04-10", "Initech", 499.0, "overdue");
  db.close();

  return demoRoot;
}
