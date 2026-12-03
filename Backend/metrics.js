import { getDatabase } from './db/database.js';

const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];
const MEMORY_LIMIT_BYTES = 299 * 1024 * 1024;

const httpRequestsTotal = new Map();
const httpDuration = new Map();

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

/**
 * Record HTTP request counter and latency histogram metrics.
 *
 * @param {{ method: string, route: string, status: number, durationSeconds: number }} info
 */
export function recordRequest({ method, route, status, durationSeconds }) {
  if (route === '/metrics') return;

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
 * Render all backend, Node.js, HTTP, and SQLite metrics in Prometheus text format.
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

  return `${lines.join('\n')}\n`;
}

export const metricsRoutes = {
  'GET /metrics': async () => ({
    raw: renderMetrics(),
    headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' },
  }),
};
