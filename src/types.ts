export type ColumnType = "number" | "currency" | "date" | "category" | "text" | "boolean";

export type FileGroup = "tabular" | "databases" | "documents";

export interface ColumnSummary {
  name: string;
  type: ColumnType;
  nullCount: number;
  min?: number;
  max?: number;
  sum?: number;
  avg?: number;
  topCategories?: Array<{ value: string; count: number }>;
  sampleValues?: string[];
}

export interface TableSummary {
  columns: ColumnSummary[];
  rowCount: number;
  previewRows: Array<Record<string, string | number | boolean | null>>;
}

export interface SQLiteTableInfo {
  name: string;
  rowCount: number;
  columns: Array<{ name: string; type: string }>;
  previewRows: Array<Record<string, string | number | boolean | null>>;
}

export interface SheetSummary {
  name: string;
  table: TableSummary;
}

export interface FileRecord {
  id: string;
  root: string;
  relPath: string;
  absPath: string;
  name: string;
  ext: string;
  group: FileGroup;
  sizeBytes: number;
  modifiedAt: string;
  kind: "csv" | "tsv" | "json" | "jsonl" | "sqlite" | "markdown" | "text" | "log" | "pdf" | "xlsx";
  table?: TableSummary;
  sheets?: SheetSummary[];
  sqlite?: {
    tables: SQLiteTableInfo[];
  };
  document?: {
    text: string;
    wordCount: number;
    severityCounts: { error: number; warn: number; info: number };
  };
}

export interface OverviewPayload {
  root: string;
  generatedAt: string;
  fileCount: number;
  totalBytes: number;
  totalRecords: number;
  anomalyCount: number;
  groups: Record<FileGroup, number>;
  charts: Array<{
    id: string;
    title: string;
    type: "line" | "bar";
    labels: string[];
    values: number[];
    accent: "emerald" | "cyan";
  }>;
  topFiles: Array<{
    id: string;
    name: string;
    relPath: string;
    group: FileGroup;
    sizeBytes: number;
    records?: number;
  }>;
}

export interface SearchHit {
  fileId: string;
  relPath: string;
  kind: FileRecord["kind"];
  group: FileGroup;
  snippet: string;
  score: number;
}

export interface ApiError {
  error: string;
}
