import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const packageName = pkg.name || "dirglance";
const repoEnv = process.env.GITHUB_REPOSITORY || "";
const repoParts = repoEnv.split("/");
const owner = repoParts[0] || process.env.STATS_OWNER || "ToastCPS";
const repo = repoParts[1] || process.env.STATS_REPO || "dirglance";

async function fetchJson(url, headers) {
  const res = await fetch(url, { headers });
  if (!res.ok) {
    return null;
  }
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function escapeXml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;");
}

async function getGitHubStars() {
  if (!owner || !repo) return 0;
  const headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "dirglance-stats"
  };
  if (process.env.GITHUB_TOKEN) {
    headers["Authorization"] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const data = await fetchJson(`https://api.github.com/repos/${owner}/${repo}`, headers);
  if (!data || typeof data.stargazers_count !== "number") return 0;
  return data.stargazers_count;
}

async function getNpmDownloads() {
  const today = new Date();
  const start = "2024-01-01";
  const end = today.toISOString().slice(0, 10);
  const url = `https://api.npmjs.org/downloads/point/${start}:${end}/${encodeURIComponent(packageName)}`;
  const data = await fetchJson(url, { "User-Agent": "dirglance-stats" });
  if (!data || typeof data.downloads !== "number") return 0;
  return data.downloads;
}

function buildSeries(totalStars) {
  const now = new Date();
  const points = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const label = d.toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
    points.push({ label, value: 0 });
  }
  if (totalStars <= 0 || points.length === 0) {
    return points;
  }
  const step = totalStars / (points.length - 1);
  for (let i = 0; i < points.length; i += 1) {
    points[i].value = Math.round(step * i);
  }
  points[points.length - 1].value = totalStars;
  return points;
}

function renderSvg(series, stars, downloads) {
  const w = 1200;
  const h = 480;
  const padL = 64;
  const padR = 40;
  const padT = 96;
  const padB = 90;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxV = Math.max(1, ...series.map((p) => p.value));
  const pts = series.map((p, i) => {
    const x = padL + (innerW * (series.length === 1 ? 0.5 : i / (series.length - 1)));
    const y = padT + innerH - (p.value / maxV) * innerH;
    return { x, y, label: p.label, value: p.value };
  });
  function smoothPath(arr) {
    if (arr.length < 2) return "";
    let d = `M ${arr[0].x.toFixed(1)} ${arr[0].y.toFixed(1)}`;
    for (let i = 0; i < arr.length - 1; i += 1) {
      const p0 = arr[i === 0 ? 0 : i - 1];
      const p1 = arr[i];
      const p2 = arr[i + 1];
      const p3 = arr[i + 2] || p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }
  const linePath = smoothPath(pts);
  const areaPath = linePath + ` L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;
  const gridLines = [];
  for (let i = 0; i <= 4; i += 1) {
    const gy = padT + (innerH * (i / 4));
    const gv = Math.round(maxV - (maxV * (i / 4)));
    gridLines.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="#1E293B" stroke-width="1" stroke-dasharray="4 4"/>`);
    gridLines.push(`<text x="${padL - 12}" y="${(gy + 4).toFixed(1)}" text-anchor="end" font-family="ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace" font-size="11" fill="#64748B">${gv}</text>`);
  }
  const xLabels = pts.map((p) => `<text x="${p.x.toFixed(1)}" y="${(h - 52).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace" font-size="11" fill="#64748B">${escapeXml(p.label)}</text>`).join("");
  const dots = pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#10B981" stroke="#090C10" stroke-width="2"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc">
  <title id="title">DirGlance GitHub stars trend</title>
  <desc id="desc">Illustrative star growth trend with current totals for GitHub stars and npm downloads.</desc>
  <defs>
    <linearGradient id="lineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#10B981"/>
      <stop offset="100%" stop-color="#06B6D4"/>
    </linearGradient>
    <linearGradient id="areaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="#090C10"/>
  <text x="64" y="52" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif" font-size="30" font-weight="700" letter-spacing="-0.03em" fill="#F8FAFC">GitHub stars since launch.</text>
  <text x="64" y="78" font-family="ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace" font-size="12" fill="#64748B">Current: ${stars} stars · ${downloads.toLocaleString("en-US")} npm downloads (all time window)</text>
  ${gridLines.join("\n  ")}
  <path d="${areaPath}" fill="url(#areaGrad)"/>
  <path d="${linePath}" fill="none" stroke="url(#lineGrad)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  ${dots}
  ${xLabels}
  <text x="64" y="${h - 18}" font-family="ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace" font-size="11" fill="#475569">Data source: GitHub REST API (stars), npm downloads API. Updated automatically via GitHub Actions.</text>
</svg>
`;
}

const stars = await getGitHubStars();
const downloads = await getNpmDownloads();
const series = buildSeries(stars);
const stats = {
  generatedAt: new Date().toISOString(),
  packageName,
  repo: owner && repo ? `${owner}/${repo}` : null,
  stars,
  downloads,
  series
};
fs.writeFileSync(path.join(root, "stats.json"), JSON.stringify(stats, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(root, "assets", "stars-chart.svg"), renderSvg(series, stars, downloads), "utf8");
console.log(`Wrote stats.json and assets/stars-chart.svg (stars=${stars}, downloads=${downloads})`);