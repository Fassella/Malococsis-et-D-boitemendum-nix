import { getDatabase } from './db/database.js';

const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];
const MEMORY_LIMIT_BYTES = 299 * 1024 * 1024;
const IGNORED_ROUTES = new Set(['/metrics', '/monitoring', '/api/monitoring', '/api/telemetry/front']);
const MAX_FRONT_PAGES = 30;

const httpRequestsTotal = new Map();
const httpDuration = new Map();

// Télémétrie front RGPD (aucune donnée personnelle : uniquement page, timings, poids et heap)
const frontPages = new Map();
let frontLastHeapMiB = 0;
let frontLastLoadMs = 0;
let frontLastFcpMs = 0;
let frontLastTransferKb = 0;
let frontViewsTotal = 0;
let frontErrorsTotal = 0;

function escapeLabel(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function formatLabels(labels) {
  const parts = Object.entries(labels).map(
    ([k, v]) => `${k}="${escapeLabel(v)}"`
  );
  return `{${parts.join(',')}}`;
}

function clampNum(value, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

function getOrCreateFrontPage(page) {
  let entry = frontPages.get(page);
  if (!entry) {
    if (frontPages.size >= MAX_FRONT_PAGES) {
      frontPages.delete(frontPages.keys().next().value);
    }
    entry = {
      page,
      views: 0,
      loadSum: 0,
      loadCount: 0,
      fcpSum: 0,
      fcpCount: 0,
      transferSum: 0,
      transferCount: 0,
      requestsSum: 0,
      errors: 0,
    };
    frontPages.set(page, entry);
  }
  return entry;
}

/**
 * Record HTTP request counter and latency histogram metrics.
 *
 * @param {{ method: string, route: string, status: number, durationSeconds: number }} info
 */
export function recordRequest({ method, route, status, durationSeconds }) {
  if (IGNORED_ROUTES.has(route)) return;

  const reqKey = `${method}|${route}|${status}`;
  const prevReq = httpRequestsTotal.get(reqKey);
  if (prevReq) {
    prevReq.count += 1;
  } else {
    httpRequestsTotal.set(reqKey, {
      method,
      route,
      status: String(status),
      count: 1,
    });
  }

  const durKey = `${method}|${route}`;
  let entry = httpDuration.get(durKey);
  if (!entry) {
    entry = {
      method,
      route,
      buckets: new Array(BUCKETS.length).fill(0),
      sum: 0,
      count: 0,
    };
    httpDuration.set(durKey, entry);
  }

  for (let i = 0; i < BUCKETS.length; i += 1) {
    if (durationSeconds <= BUCKETS[i]) {
      entry.buckets[i] += 1;
    }
  }
  entry.sum += durationSeconds;
  entry.count += 1;
}

function querySqliteCounts() {
  try {
    const db = getDatabase();
    return {
      users: db.prepare('SELECT COUNT(*) AS n FROM users').get()?.n ?? 0,
      spots: db.prepare('SELECT COUNT(*) AS n FROM spots').get()?.n ?? 0,
      sessions: db.prepare('SELECT COUNT(*) AS n FROM sessions').get()?.n ?? 0,
      pollutions:
        db.prepare('SELECT COUNT(*) AS n FROM session_pollutions').get()?.n ?? 0,
    };
  } catch {
    return null;
  }
}

/**
 * Render all backend, frontend, Node.js, HTTP, and SQLite metrics in Prometheus text format.
 *
 * @returns {string} Prometheus 0.0.4 exposition text.
 */
export function renderMetrics() {
  const mem = process.memoryUsage();
  const lines = [];

  lines.push('# HELP process_resident_memory_bytes Resident memory size in bytes.');
  lines.push('# TYPE process_resident_memory_bytes gauge');
  lines.push(`process_resident_memory_bytes ${mem.rss}`);

  lines.push('# HELP nodejs_heap_size_used_bytes Process heap space used in bytes.');
  lines.push('# TYPE nodejs_heap_size_used_bytes gauge');
  lines.push(`nodejs_heap_size_used_bytes ${mem.heapUsed}`);

  lines.push('# HELP nodejs_heap_size_total_bytes Process heap space total in bytes.');
  lines.push('# TYPE nodejs_heap_size_total_bytes gauge');
  lines.push(`nodejs_heap_size_total_bytes ${mem.heapTotal}`);

  lines.push('# HELP nodejs_external_memory_bytes Node.js external memory size in bytes.');
  lines.push('# TYPE nodejs_external_memory_bytes gauge');
  lines.push(`nodejs_external_memory_bytes ${mem.external}`);

  lines.push('# HELP process_uptime_seconds Node.js process uptime in seconds.');
  lines.push('# TYPE process_uptime_seconds gauge');
  lines.push(`process_uptime_seconds ${process.uptime().toFixed(3)}`);

  lines.push('# HELP surfrider_memory_limit_bytes Configured container memory ceiling (299 MiB).');
  lines.push('# TYPE surfrider_memory_limit_bytes gauge');
  lines.push(`surfrider_memory_limit_bytes ${MEMORY_LIMIT_BYTES}`);

  lines.push('# HELP http_requests_total Total number of HTTP requests handled.');
  lines.push('# TYPE http_requests_total counter');
  for (const item of httpRequestsTotal.values()) {
    lines.push(
      `http_requests_total${formatLabels({
        method: item.method,
        route: item.route,
        status: item.status,
      })} ${item.count}`
    );
  }

  lines.push('# HELP http_request_duration_seconds HTTP request latency in seconds.');
  lines.push('# TYPE http_request_duration_seconds histogram');
  for (const entry of httpDuration.values()) {
    for (let i = 0; i < BUCKETS.length; i += 1) {
      lines.push(
        `http_request_duration_seconds_bucket${formatLabels({
          method: entry.method,
          route: entry.route,
          le: String(BUCKETS[i]),
        })} ${entry.buckets[i]}`
      );
    }
    lines.push(
      `http_request_duration_seconds_bucket${formatLabels({
        method: entry.method,
        route: entry.route,
        le: '+Inf',
      })} ${entry.count}`
    );
    lines.push(
      `http_request_duration_seconds_sum${formatLabels({
        method: entry.method,
        route: entry.route,
      })} ${entry.sum}`
    );
    lines.push(
      `http_request_duration_seconds_count${formatLabels({
        method: entry.method,
        route: entry.route,
      })} ${entry.count}`
    );
  }

  const counts = querySqliteCounts();
  if (counts) {
    lines.push('# HELP surfrider_users_total Number of registered users in SQLite.');
    lines.push('# TYPE surfrider_users_total gauge');
    lines.push(`surfrider_users_total ${counts.users}`);

    lines.push('# HELP surfrider_spots_total Number of surf spots in SQLite.');
    lines.push('# TYPE surfrider_spots_total gauge');
    lines.push(`surfrider_spots_total ${counts.spots}`);

    lines.push('# HELP surfrider_sessions_total Number of logged surf sessions in SQLite.');
    lines.push('# TYPE surfrider_sessions_total gauge');
    lines.push(`surfrider_sessions_total ${counts.sessions}`);

    lines.push('# HELP surfrider_pollutions_total Number of reported pollution entries in SQLite.');
    lines.push('# TYPE surfrider_pollutions_total gauge');
    lines.push(`surfrider_pollutions_total ${counts.pollutions}`);
  }

  // Métriques Front-end
  let globalLoadSum = 0;
  let globalLoadCount = 0;
  let globalFcpSum = 0;
  let globalFcpCount = 0;
  let globalTransferSum = 0;
  let globalTransferCount = 0;

  lines.push('# HELP surfrider_front_pageviews_total Frontend page views observed.');
  lines.push('# TYPE surfrider_front_pageviews_total counter');
  for (const p of frontPages.values()) {
    lines.push(`surfrider_front_pageviews_total${formatLabels({ page: p.page })} ${p.views}`);
    globalLoadSum += p.loadSum;
    globalLoadCount += p.loadCount;
    globalFcpSum += p.fcpSum;
    globalFcpCount += p.fcpCount;
    globalTransferSum += p.transferSum;
    globalTransferCount += p.transferCount;
  }

  lines.push('# HELP surfrider_front_load_ms_avg Average page load duration in ms.');
  lines.push('# TYPE surfrider_front_load_ms_avg gauge');
  for (const p of frontPages.values()) {
    const avg = p.loadCount > 0 ? p.loadSum / p.loadCount : 0;
    lines.push(`surfrider_front_load_ms_avg${formatLabels({ page: p.page })} ${avg.toFixed(1)}`);
  }

  lines.push('# HELP surfrider_front_fcp_ms_avg Average First Contentful Paint in ms.');
  lines.push('# TYPE surfrider_front_fcp_ms_avg gauge');
  for (const p of frontPages.values()) {
    const avg = p.fcpCount > 0 ? p.fcpSum / p.fcpCount : 0;
    lines.push(`surfrider_front_fcp_ms_avg${formatLabels({ page: p.page })} ${avg.toFixed(1)}`);
  }

  lines.push('# HELP surfrider_front_transfer_kb_avg Average network payload per page in KiB.');
  lines.push('# TYPE surfrider_front_transfer_kb_avg gauge');
  for (const p of frontPages.values()) {
    const avg = p.transferCount > 0 ? p.transferSum / p.transferCount : 0;
    lines.push(`surfrider_front_transfer_kb_avg${formatLabels({ page: p.page })} ${avg.toFixed(1)}`);
  }

  lines.push('# HELP surfrider_front_errors_total Frontend JS errors recorded per page.');
  lines.push('# TYPE surfrider_front_errors_total counter');
  for (const p of frontPages.values()) {
    lines.push(`surfrider_front_errors_total${formatLabels({ page: p.page })} ${p.errors}`);
  }

  const globalLoadAvg = globalLoadCount > 0 ? globalLoadSum / globalLoadCount : frontLastLoadMs;
  const globalFcpAvg = globalFcpCount > 0 ? globalFcpSum / globalFcpCount : frontLastFcpMs;
  const globalTransferAvg =
    globalTransferCount > 0 ? globalTransferSum / globalTransferCount : frontLastTransferKb;

  lines.push('# HELP surfrider_front_load_ms_global_avg Global average frontend load time in ms.');
  lines.push('# TYPE surfrider_front_load_ms_global_avg gauge');
  lines.push(`surfrider_front_load_ms_global_avg ${globalLoadAvg.toFixed(1)}`);

  lines.push('# HELP surfrider_front_fcp_ms_global_avg Global average First Contentful Paint in ms.');
  lines.push('# TYPE surfrider_front_fcp_ms_global_avg gauge');
  lines.push(`surfrider_front_fcp_ms_global_avg ${globalFcpAvg.toFixed(1)}`);

  lines.push('# HELP surfrider_front_transfer_kb_global_avg Global average frontend transfer size in KiB.');
  lines.push('# TYPE surfrider_front_transfer_kb_global_avg gauge');
  lines.push(`surfrider_front_transfer_kb_global_avg ${globalTransferAvg.toFixed(1)}`);

  lines.push('# HELP surfrider_front_js_heap_mib Latest reported browser JS heap size in MiB.');
  lines.push('# TYPE surfrider_front_js_heap_mib gauge');
  lines.push(`surfrider_front_js_heap_mib ${frontLastHeapMiB.toFixed(1)}`);

  lines.push('# HELP surfrider_front_views_sum Total frontend views recorded.');
  lines.push('# TYPE surfrider_front_views_sum counter');
  lines.push(`surfrider_front_views_sum ${frontViewsTotal}`);

  lines.push('# HELP surfrider_front_errors_sum Total frontend runtime JS errors recorded.');
  lines.push('# TYPE surfrider_front_errors_sum counter');
  lines.push(`surfrider_front_errors_sum ${frontErrorsTotal}`);

  return `${lines.join('\n')}\n`;
}

const monitoringHtml = String.raw`<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Surfrider — Live Monitoring (Back &amp; Front)</title>
    <style>
      :root {
        --bg: #111217;
        --panel: #181b1f;
        --border: #2c3235;
        --text: #e6edf3;
        --muted: #8b949e;
        --green: #73bf69;
        --blue: #5794f2;
        --amber: #ff9830;
        --red: #f2495c;
        --purple: #b877d9;
        --cyan: #38bdf8;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: var(--bg);
        color: var(--text);
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
      }
      .grid {
        max-width: 1360px;
        margin: 0 auto;
        padding: 16px;
        display: grid;
        grid-template-columns: repeat(12, 1fr);
        gap: 12px;
      }
      .card {
        background: var(--panel);
        border: 1px solid var(--border);
        border-radius: 4px;
        padding: 14px 16px;
      }
      .kpi { grid-column: span 3; }
      .chart-half { grid-column: span 6; }
      .full { grid-column: span 12; }
      @media (max-width: 960px) {
        .kpi { grid-column: span 6; }
        .chart-half { grid-column: span 12; }
      }
      @media (max-width: 560px) {
        .kpi { grid-column: span 12; }
      }
      .card-title {
        font-size: 12px;
        font-weight: 600;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin-bottom: 10px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .kpi-value {
        font-size: 28px;
        font-weight: 700;
        line-height: 1.15;
      }
      .kpi-sub {
        margin-top: 6px;
        font-size: 12px;
        color: var(--muted);
      }
      .sqlite-row {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-top: 4px;
      }
      .sqlite-item { text-align: center; }
      .sqlite-num { font-size: 20px; font-weight: 700; color: var(--green); }
      .sqlite-lbl { font-size: 11px; color: var(--muted); }
      .canvas-wrap {
        position: relative;
        width: 100%;
        height: 220px;
      }
      canvas { width: 100%; height: 100%; display: block; }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        margin-top: 8px;
        font-size: 12px;
        color: var(--muted);
      }
      .legend span { display: inline-flex; align-items: center; gap: 6px; }
      .swatch { width: 12px; height: 3px; display: inline-block; }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }
      th, td {
        text-align: left;
        padding: 8px 10px;
        border-bottom: 1px solid var(--border);
      }
      th { color: var(--muted); font-weight: 600; font-size: 12px; }
      .badge {
        display: inline-block;
        padding: 2px 6px;
        border-radius: 3px;
        font-size: 11px;
        font-weight: 600;
      }
      .b2xx { background: rgba(115, 191, 105, 0.16); color: var(--green); }
      .b4xx { background: rgba(255, 152, 48, 0.18); color: var(--amber); }
      .b5xx { background: rgba(242, 73, 92, 0.18); color: var(--red); }
      .empty { color: var(--muted); font-style: italic; padding: 12px 0; }
    </style>
  </head>
  <body>
    <main class="grid">
      <!-- Ligne 1 : Back-end -->
      <section class="card kpi">
        <div class="card-title"><span>RAM Backend (RSS)</span><span id="ramPct">—</span></div>
        <div class="kpi-value" id="ramVal">—</div>
        <div class="kpi-sub" id="ramSub">Plafond conteneur : 299 Mo</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>Heap V8 utilisé</span></div>
        <div class="kpi-value" id="heapVal" style="color:var(--blue)">—</div>
        <div class="kpi-sub" id="heapSub">—</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>Débit API en live</span><span id="latAvg">—</span></div>
        <div class="kpi-value" id="rpsVal" style="color:var(--green)">0.0 req/s</div>
        <div class="kpi-sub" id="totalReqSub">Total : 0 requêtes</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>SQLite &amp; Uptime</span><span id="uptimeVal">—</span></div>
        <div class="sqlite-row">
          <div class="sqlite-item"><div class="sqlite-num" id="sqSpots">—</div><div class="sqlite-lbl">Spots</div></div>
          <div class="sqlite-item"><div class="sqlite-num" id="sqSessions">—</div><div class="sqlite-lbl">Sessions</div></div>
          <div class="sqlite-item"><div class="sqlite-num" id="sqUsers">—</div><div class="sqlite-lbl">Comptes</div></div>
          <div class="sqlite-item"><div class="sqlite-num" id="sqPolls">—</div><div class="sqlite-lbl">Pollutions</div></div>
        </div>
      </section>

      <!-- Ligne 2 : Front-end -->
      <section class="card kpi">
        <div class="card-title"><span>Front · Chargement moy.</span></div>
        <div class="kpi-value" id="fLoadVal" style="color:var(--purple)">—</div>
        <div class="kpi-sub" id="fFcpSub">FCP moy. : —</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>Front · Poids moy. / page</span></div>
        <div class="kpi-value" id="fWeightVal" style="color:var(--cyan)">—</div>
        <div class="kpi-sub" id="fWeightSub">Sobriété réseau</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>Front · RAM navigateur</span></div>
        <div class="kpi-value" id="fHeapVal" style="color:var(--green)">—</div>
        <div class="kpi-sub" id="fHeapSub">Heap JS (Chromium)</div>
      </section>

      <section class="card kpi">
        <div class="card-title"><span>Front · Pages vues &amp; Erreurs</span></div>
        <div class="kpi-value" id="fViewsVal" style="color:var(--amber)">0</div>
        <div class="kpi-sub" id="fErrSub">Erreurs JS : 0</div>
      </section>

      <!-- Ligne 3 : Graphiques Back & Front -->
      <section class="card chart-half">
        <div class="card-title"><span>Consommation RAM Backend vs Plafond 299 Mo</span><span style="color:var(--muted)">60 derniers points</span></div>
        <div class="canvas-wrap"><canvas id="ramChart"></canvas></div>
        <div class="legend">
          <span><i class="swatch" style="background:var(--green)"></i>RAM RSS (Mo)</span>
          <span><i class="swatch" style="background:var(--blue)"></i>Heap V8 (Mo)</span>
          <span><i class="swatch" style="border-top:2px dashed var(--red);height:0"></i>Plafond 299 Mo</span>
        </div>
      </section>

      <section class="card chart-half">
        <div class="card-title"><span>Débit API (req/s) &amp; Latence Backend (ms)</span><span style="color:var(--muted)">60 derniers points</span></div>
        <div class="canvas-wrap"><canvas id="trafficChart"></canvas></div>
        <div class="legend">
          <span><i class="swatch" style="background:var(--green)"></i>Débit (req/s)</span>
          <span><i class="swatch" style="background:var(--amber)"></i>Latence moy. (ms)</span>
        </div>
      </section>

      <section class="card chart-half">
        <div class="card-title"><span>Front · Temps de chargement &amp; FCP (ms)</span><span style="color:var(--muted)">60 derniers points</span></div>
        <div class="canvas-wrap"><canvas id="frontPerfChart"></canvas></div>
        <div class="legend">
          <span><i class="swatch" style="background:var(--purple)"></i>Chargement moy. (ms)</span>
          <span><i class="swatch" style="background:var(--cyan)"></i>FCP moy. (ms)</span>
        </div>
      </section>

      <section class="card chart-half">
        <div class="card-title"><span>Front · Poids réseau (Ko) &amp; RAM JS (Mo)</span><span style="color:var(--muted)">60 derniers points</span></div>
        <div class="canvas-wrap"><canvas id="frontWeightChart"></canvas></div>
        <div class="legend">
          <span><i class="swatch" style="background:var(--blue)"></i>Poids moy. (Ko)</span>
          <span><i class="swatch" style="background:var(--green)"></i>RAM navigateur (Mo)</span>
        </div>
      </section>

      <!-- Ligne 4 : Tableaux -->
      <section class="card full">
        <div class="card-title"><span>Pages Front (Sobriété &amp; Performance)</span></div>
        <div id="frontTableWrap"><div class="empty">Naviguez sur le site front pour collecter les mesures navigateur...</div></div>
      </section>

      <section class="card full">
        <div class="card-title"><span>Requêtes API par route et code HTTP</span></div>
        <div id="routesTableWrap"><div class="empty">En attente de trafic API...</div></div>
      </section>
    </main>

    <script>
      const MAX_POINTS = 60;
      const history = [];
      let prevSample = null;

      const el = (id) => document.getElementById(id);

      function parseLabels(raw) {
        const out = {};
        if (!raw) return out;
        const re = /(\w+)="((?:[^"\\]|\\.)*)"/g;
        let m;
        while ((m = re.exec(raw)) !== null) {
          out[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
        }
        return out;
      }

      function parsePrometheus(text) {
        const gauges = {};
        const requests = [];
        const routeDur = new Map();
        const frontMap = new Map();
        let durSum = 0;
        let durCount = 0;

        for (const line of text.split('\n')) {
          if (!line || line.startsWith('#')) continue;
          const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
          if (!m) continue;
          const [, name, labelStr, valStr] = m;
          const value = Number(valStr);
          if (!Number.isFinite(value)) continue;

          if (!labelStr) {
            gauges[name] = value;
            continue;
          }
          const labels = parseLabels(labelStr);
          if (name === 'http_requests_total') {
            requests.push({ ...labels, value });
          } else if (name === 'http_request_duration_seconds_sum') {
            durSum += value;
            const k = labels.method + '|' + labels.route;
            const cur = routeDur.get(k) || { sum: 0, count: 0 };
            cur.sum = value;
            routeDur.set(k, cur);
          } else if (name === 'http_request_duration_seconds_count') {
            durCount += value;
            const k = labels.method + '|' + labels.route;
            const cur = routeDur.get(k) || { sum: 0, count: 0 };
            cur.count = value;
            routeDur.set(k, cur);
          } else if (name.startsWith('surfrider_front_') && labels.page) {
            const p = frontMap.get(labels.page) || { page: labels.page, views: 0, loadMs: 0, fcpMs: 0, transferKb: 0, errors: 0 };
            if (name === 'surfrider_front_pageviews_total') p.views = value;
            else if (name === 'surfrider_front_load_ms_avg') p.loadMs = value;
            else if (name === 'surfrider_front_fcp_ms_avg') p.fcpMs = value;
            else if (name === 'surfrider_front_transfer_kb_avg') p.transferKb = value;
            else if (name === 'surfrider_front_errors_total') p.errors = value;
            frontMap.set(labels.page, p);
          }
        }
        const totalRequests = requests.reduce((s, r) => s + r.value, 0);
        return {
          gauges,
          requests,
          routeDur,
          frontPages: [...frontMap.values()],
          totalRequests,
          durSum,
          durCount,
        };
      }

      function drawChart(canvas, seriesList, options) {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(200, Math.floor(rect.width));
        const h = Math.max(120, Math.floor(rect.height));
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        const pad = { top: 12, right: 14, bottom: 24, left: 52 };
        const plotW = w - pad.left - pad.right;
        const plotH = h - pad.top - pad.bottom;

        ctx.clearRect(0, 0, w, h);

        let maxVal = options.fixedMax ?? (options.minMax ?? 10);
        if (!options.fixedMax) {
          for (const s of seriesList) {
            for (const v of s.data) {
              if (v > maxVal) maxVal = v;
            }
          }
          maxVal = Math.max(options.minMax ?? 1, maxVal * 1.15);
        }

        ctx.strokeStyle = '#262a30';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#8b949e';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        const ticks = 4;
        for (let i = 0; i <= ticks; i += 1) {
          const frac = i / ticks;
          const y = pad.top + plotH - frac * plotH;
          ctx.beginPath();
          ctx.moveTo(pad.left, y);
          ctx.lineTo(w - pad.right, y);
          ctx.stroke();
          const labelVal = maxVal * frac;
          ctx.fillText(
            (labelVal >= 10 ? labelVal.toFixed(0) : labelVal.toFixed(1)) + (options.unit || ''),
            pad.left - 6,
            y
          );
        }

        if (options.limitValue !== undefined && options.limitValue <= maxVal) {
          const ly = pad.top + plotH - (options.limitValue / maxVal) * plotH;
          ctx.save();
          ctx.strokeStyle = '#f2495c';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(pad.left, ly);
          ctx.lineTo(w - pad.right, ly);
          ctx.stroke();
          ctx.restore();
        }

        const n = history.length;
        if (n >= 1) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#8b949e';
          const firstLbl = history[0].timeLabel;
          const lastLbl = history[n - 1].timeLabel;
          ctx.fillText(firstLbl, pad.left + 16, h - 18);
          if (n > 1) ctx.fillText(lastLbl, w - pad.right - 16, h - 18);
        }

        for (const s of seriesList) {
          if (!s.data.length) continue;
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          s.data.forEach((v, idx) => {
            const x =
              n <= 1
                ? pad.left + plotW / 2
                : pad.left + (idx / (MAX_POINTS - 1)) * plotW + ((MAX_POINTS - n) / (MAX_POINTS - 1)) * plotW;
            const y = pad.top + plotH - Math.min(1, Math.max(0, v / maxVal)) * plotH;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
      }

      function renderFrontTable(pages) {
        const wrap = el('frontTableWrap');
        if (!pages.length) {
          wrap.innerHTML = '<div class="empty">Naviguez sur le site front pour collecter les mesures navigateur...</div>';
          return;
        }
        const sorted = [...pages].sort((a, b) => b.views - a.views);
        const rows = sorted
          .map((p) => {
            const errCls = p.errors > 0 ? 'b5xx' : 'b2xx';
            return '<tr><td><code>' + p.page + '</code></td><td><strong>' + p.views + '</strong></td><td>' + p.loadMs.toFixed(0) + ' ms</td><td>' + p.fcpMs.toFixed(0) + ' ms</td><td>' + p.transferKb.toFixed(1) + ' Ko</td><td><span class="badge ' + errCls + '">' + p.errors + '</span></td></tr>';
          })
          .join('');
        wrap.innerHTML = '<table><thead><tr><th>Page</th><th>Vues</th><th>Chargement moy.</th><th>FCP moy.</th><th>Poids moy.</th><th>Erreurs JS</th></tr></thead><tbody>' + rows + '</tbody></table>';
      }

      function renderTable(requests, routeDur) {
        const wrap = el('routesTableWrap');
        if (!requests.length) {
          wrap.innerHTML = '<div class="empty">Aucune requête applicative enregistrée pour le moment.</div>';
          return;
        }
        const sorted = [...requests].sort((a, b) => b.value - a.value);
        const rows = sorted
          .map((r) => {
            const code = Number(r.status);
            const cls = code >= 500 ? 'b5xx' : code >= 400 ? 'b4xx' : 'b2xx';
            const d = routeDur.get(r.method + '|' + r.route);
            const lat = d && d.count > 0 ? ((d.sum / d.count) * 1000).toFixed(1) + ' ms' : '—';
            return '<tr><td><code>' + r.method + '</code></td><td><code>' + r.route + '</code></td><td><span class="badge ' + cls + '">' + r.status + '</span></td><td><strong>' + r.value + '</strong></td><td>' + lat + '</td></tr>';
          })
          .join('');
        wrap.innerHTML = '<table><thead><tr><th>Méthode</th><th>Route</th><th>Statut</th><th>Requêtes</th><th>Latence moy.</th></tr></thead><tbody>' + rows + '</tbody></table>';
      }

      function formatUptime(sec) {
        if (!Number.isFinite(sec)) return '—';
        if (sec < 60) return Math.floor(sec) + ' s';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return m + 'm ' + s + 's';
      }

      function drawAllCharts() {
        drawChart(
          el('ramChart'),
          [
            { color: '#73bf69', data: history.map((p) => p.rssMiB) },
            { color: '#5794f2', data: history.map((p) => p.heapMiB) },
          ],
          { fixedMax: 320, limitValue: 299, unit: ' Mo' }
        );
        drawChart(
          el('trafficChart'),
          [
            { color: '#73bf69', data: history.map((p) => p.rps) },
            { color: '#ff9830', data: history.map((p) => p.avgLatMs) },
          ],
          { unit: '' }
        );
        drawChart(
          el('frontPerfChart'),
          [
            { color: '#b877d9', data: history.map((p) => p.fLoadMs) },
            { color: '#38bdf8', data: history.map((p) => p.fFcpMs) },
          ],
          { minMax: 100, unit: ' ms' }
        );
        drawChart(
          el('frontWeightChart'),
          [
            { color: '#5794f2', data: history.map((p) => p.fTransferKb) },
            { color: '#73bf69', data: history.map((p) => p.fHeapMiB) },
          ],
          { minMax: 20, unit: '' }
        );
      }

      function renderAll(parsed) {
        const now = Date.now();
        const rssMiB = (parsed.gauges.process_resident_memory_bytes || 0) / (1024 * 1024);
        const heapMiB = (parsed.gauges.nodejs_heap_size_used_bytes || 0) / (1024 * 1024);
        const heapTotalMiB = (parsed.gauges.nodejs_heap_size_total_bytes || 0) / (1024 * 1024);
        const extMiB = (parsed.gauges.nodejs_external_memory_bytes || 0) / (1024 * 1024);
        const limitMiB = (parsed.gauges.surfrider_memory_limit_bytes || 299 * 1024 * 1024) / (1024 * 1024);

        let rps = 0;
        let avgLatMs = parsed.durCount > 0 ? (parsed.durSum / parsed.durCount) * 1000 : 0;

        if (prevSample) {
          const dt = Math.max(0.2, (now - prevSample.time) / 1000);
          const dReq = Math.max(0, parsed.totalRequests - prevSample.totalRequests);
          rps = dReq / dt;
          const dCount = parsed.durCount - prevSample.durCount;
          const dSum = parsed.durSum - prevSample.durSum;
          if (dCount > 0 && dSum >= 0) {
            avgLatMs = (dSum / dCount) * 1000;
          }
        }
        prevSample = { time: now, totalRequests: parsed.totalRequests, durSum: parsed.durSum, durCount: parsed.durCount };

        const pct = (rssMiB / limitMiB) * 100;
        const ramEl = el('ramVal');
        ramEl.textContent = rssMiB.toFixed(1) + ' Mo';
        ramEl.style.color = pct >= 85 ? 'var(--red)' : pct >= 67 ? 'var(--amber)' : 'var(--green)';
        el('ramPct').textContent = pct.toFixed(1) + ' %';
        el('ramSub').textContent = 'Plafond : ' + limitMiB.toFixed(0) + ' Mo (Heap ' + heapMiB.toFixed(1) + ' Mo)';

        el('heapVal').textContent = heapMiB.toFixed(1) + ' Mo';
        el('heapSub').textContent = 'Alloué : ' + heapTotalMiB.toFixed(1) + ' Mo · Ext : ' + extMiB.toFixed(1) + ' Mo';

        el('rpsVal').textContent = rps.toFixed(1) + ' req/s';
        el('latAvg').textContent = 'moy. ' + avgLatMs.toFixed(1) + ' ms';
        el('totalReqSub').textContent = 'Total : ' + parsed.totalRequests + ' requêtes';

        el('uptimeVal').textContent = 'Uptime ' + formatUptime(parsed.gauges.process_uptime_seconds);
        el('sqSpots').textContent = parsed.gauges.surfrider_spots_total ?? '—';
        el('sqSessions').textContent = parsed.gauges.surfrider_sessions_total ?? '—';
        el('sqUsers').textContent = parsed.gauges.surfrider_users_total ?? '—';
        el('sqPolls').textContent = parsed.gauges.surfrider_pollutions_total ?? '—';

        // Front-end KPIs
        const fLoadMs = parsed.gauges.surfrider_front_load_ms_global_avg || 0;
        const fFcpMs = parsed.gauges.surfrider_front_fcp_ms_global_avg || 0;
        const fTransferKb = parsed.gauges.surfrider_front_transfer_kb_global_avg || 0;
        const fHeapMiB = parsed.gauges.surfrider_front_js_heap_mib || 0;
        const fViews = parsed.gauges.surfrider_front_views_sum || 0;
        const fErrors = parsed.gauges.surfrider_front_errors_sum || 0;

        el('fLoadVal').textContent = fViews > 0 ? fLoadMs.toFixed(0) + ' ms' : '—';
        el('fFcpSub').textContent = 'FCP moy. : ' + (fViews > 0 ? fFcpMs.toFixed(0) + ' ms' : '—');
        el('fWeightVal').textContent = fViews > 0 ? fTransferKb.toFixed(1) + ' Ko' : '—';
        el('fWeightSub').textContent = fTransferKb > 0 && fTransferKb < 500 ? 'Sobre (< 500 Ko)' : 'Transfert réseau';
        el('fHeapVal').textContent = fHeapMiB > 0 ? fHeapMiB.toFixed(1) + ' Mo' : 'N/A';
        el('fHeapSub').textContent = fHeapMiB > 0 ? 'Heap JS navigateur' : 'Mesure Chromium uniquement';
        el('fViewsVal').textContent = String(fViews);
        el('fErrSub').textContent = 'Erreurs JS : ' + fErrors;

        const timeLabel = new Date(now).toLocaleTimeString('fr-FR', { hour12: false });
        history.push({ timeLabel, rssMiB, heapMiB, rps, avgLatMs, fLoadMs, fFcpMs, fTransferKb, fHeapMiB });
        if (history.length > MAX_POINTS) history.shift();

        drawAllCharts();
        renderFrontTable(parsed.frontPages);
        renderTable(parsed.requests, parsed.routeDur);
      }

      async function poll() {
        try {
          const res = await fetch('/metrics', { cache: 'no-store' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const text = await res.text();
          renderAll(parsePrometheus(text));
        } catch (err) {
          console.error('Erreur /metrics :', err);
        }
      }

      window.addEventListener('resize', () => {
        if (history.length) drawAllCharts();
      });

      poll();
      setInterval(poll, 2000);
    </script>
  </body>
</html>
`;

const serveMonitoring = async () => ({
  raw: monitoringHtml,
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
});

export const metricsRoutes = {
  'GET /metrics': async () => ({
    raw: renderMetrics(),
    headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' },
  }),
  'GET /monitoring': serveMonitoring,
  'GET /api/monitoring': serveMonitoring,
  'POST /api/telemetry/front': async ({ body }) => {
    const rawPage = String(body.page || 'index.html').split('/').pop() || 'index.html';
    const page = /^[\w.-]{1,40}$/.test(rawPage) ? rawPage : 'autre';
    const entry = getOrCreateFrontPage(page);

    const loadMs = clampNum(body.loadMs, 0, 60000);
    const fcpMs = clampNum(body.fcpMs, 0, 60000);
    const transferKb = clampNum(body.transferKb, 0, 50000);
    const requests = clampNum(body.requests, 0, 500);
    const jsHeapMiB = clampNum(body.jsHeapMiB, 0, 2048);
    const errors = clampNum(body.errors, 0, 50);

    if (errors && errors > 0 && loadMs === null && transferKb === null) {
      entry.errors += errors;
      frontErrorsTotal += errors;
      return { status: 204 };
    }

    entry.views += 1;
    frontViewsTotal += 1;
    if (loadMs !== null) {
      entry.loadSum += loadMs;
      entry.loadCount += 1;
      frontLastLoadMs = loadMs;
    }
    if (fcpMs !== null) {
      entry.fcpSum += fcpMs;
      entry.fcpCount += 1;
      frontLastFcpMs = fcpMs;
    }
    if (transferKb !== null) {
      entry.transferSum += transferKb;
      entry.transferCount += 1;
      frontLastTransferKb = transferKb;
    }
    if (requests !== null) {
      entry.requestsSum += requests;
    }
    if (jsHeapMiB !== null) {
      frontLastHeapMiB = jsHeapMiB;
    }
    if (errors !== null && errors > 0) {
      entry.errors += errors;
      frontErrorsTotal += errors;
    }

    return { status: 204 };
  },
};
