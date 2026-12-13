import { FileRecord, OverviewPayload } from "./types.js";

export interface OverviewContext {
  root: string;
  files: FileRecord[];
}

export function buildOverview(ctx: OverviewContext): OverviewPayload {
  const files = ctx.files;
  const fileCount = files.length;
  const totalBytes = files.reduce((a, f) => a + f.sizeBytes, 0);
  let totalRecords = 0;
  let anomalyCount = 0;
  for (const f of files) {
    if (f.table) totalRecords += f.table.rowCount;
    if (f.sqlite) totalRecords += f.sqlite.tables.reduce((a, t) => a + t.rowCount, 0);
    if (f.document) anomalyCount += f.document.severityCounts.error + f.document.severityCounts.warn;
  }
  const groups = {
    tabular: files.filter((f) => f.group === "tabular").length,
    databases: files.filter((f) => f.group === "databases").length,
    documents: files.filter((f) => f.group === "documents").length
  };
  const charts: OverviewPayload["charts"] = [];
  const firstTabular = files.find((f) => f.table && f.table.columns.some((c) => c.type === "number" || c.type === "currency"));
  if (firstTabular && firstTabular.table) {
    const numericCol = firstTabular.table.columns.find((c) => c.type === "number" || c.type === "currency");
    const dateCol = firstTabular.table.columns.find((c) => c.type === "date");
    if (numericCol && dateCol) {
      const labels: string[] = [];
      const values: number[] = [];
      for (const row of firstTabular.table.previewRows.slice(0, 12)) {
        const d = String(row[dateCol.name] ?? "");
        const raw = row[numericCol.name];
        const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[$,€£,]/g, ""));
        if (!d || Number.isNaN(n)) continue;
        labels.push(d);
        values.push(n);
      }
      if (labels.length > 0) {
        charts.push({
          id: "trend-1",
          title: `${numericCol.name} over ${dateCol.name}`,
          type: "line",
          labels,
          values,
          accent: "emerald"
        });
      }
    } else if (numericCol) {
      const labels = firstTabular.table.previewRows.slice(0, 10).map((_, i) => `Row ${i + 1}`);
      const values = firstTabular.table.previewRows.slice(0, 10).map((row) => {
        const raw = row[numericCol.name];
        return typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[$,€£,]/g, "")) || 0;
      });
      charts.push({
        id: "bars-1",
        title: `${numericCol.name} preview`,
        type: "bar",
        labels,
        values,
        accent: "cyan"
      });
    }
  }
  const topFiles = [...files]
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, 8)
    .map((f) => {
      const records = f.table?.rowCount ?? f.sqlite?.tables.reduce((a, t) => a + t.rowCount, 0);
      return {
        id: f.id,
        name: f.name,
        relPath: f.relPath,
        group: f.group,
        sizeBytes: f.sizeBytes,
        ...(records !== undefined ? { records } : {})
      };
    });
  return {
    root: ctx.root,
    generatedAt: new Date().toISOString(),
    fileCount,
    totalBytes,
    totalRecords,
    anomalyCount,
    groups,
    charts,
    topFiles
  };
}
