import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openDatabase } from '../db/database.js';
import { seed } from '../db/seed.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '..');

const TOTAL_REQUESTS = Number(process.env.BENCH_REQUESTS) || 2000;
const CONCURRENCY = Number(process.env.BENCH_CONCURRENCY) || 25;
const LIMIT_MIB = Number(process.env.BENCH_LIMIT_MIB) || 299;
const EXTERNAL_URL = process.env.BENCH_URL?.replace(/\/$/, '') || null;
const CONTAINER_NAME = process.env.BENCH_CONTAINER || null;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`Le serveur s'est arrêté prématurément (code ${child.exitCode})`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Serveur pas encore prêt
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timeout en attendant ${baseUrl}/api/health`);
}

function parseDockerMemToMiB(memStr) {
  const match = memStr.match(/([\d.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)/i);
  if (!match) return null;
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 'b') return val / (1024 * 1024);
  if (unit === 'kib') return val / 1024;
  if (unit === 'kb') return (val * 1000) / (1024 * 1024);
  if (unit === 'mib') return val;
  if (unit === 'mb') return (val * 1_000_000) / (1024 * 1024);
  if (unit === 'gib') return val * 1024;
  if (unit === 'gb') return (val * 1_000_000_000) / (1024 * 1024);
  return null;
}

async function measureProcessRam(pid) {
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-Process -Id ${pid}).WorkingSet64`,
    ]);
    const bytes = Number(stdout.trim());
    return {
      source: 'WorkingSet64 (Windows)',
      mib: bytes / (1024 * 1024),
      raw: `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes} B)`,
    };
  }

  const { stdout } = await execFileAsync('ps', ['-o', 'rss=', '-p', String(pid)]);
  const kib = Number(stdout.trim());
  return {
    source: 'ps rss',
    mib: kib / 1024,
    raw: `${(kib / 1024).toFixed(2)} MiB (${kib} KiB)`,
  };
}

async function measureDockerStats(containerName) {
  const { stdout } = await execFileAsync('docker', [
    'stats',
    '--no-stream',
    '--format',
    '{{.MemUsage}} | {{.MemPerc}} | {{.CPUPerc}}',
    containerName,
  ]);
  const raw = stdout.trim();
  const usedPart = raw.split('/')[0]?.trim() ?? '';
  return {
    source: `docker stats (${containerName})`,
    mib: parseDockerMemToMiB(usedPart) ?? 0,
    raw,
  };
}

function getDockerMemoryLimitMiB(containerName) {
  try {
    const out = execFileSync(
      'docker',
      ['inspect', containerName, '--format', '{{.HostConfig.Memory}}'],
      { encoding: 'utf8' }
    ).trim();
    const bytes = Number(out);
    return Number.isFinite(bytes) && bytes > 0 ? bytes / (1024 * 1024) : null;
  } catch {
    return null;
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function loginSurfer(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'surfeur', password: 'surfeur123' }),
    });
    if (!res.ok) return null;
    return res.headers.get('set-cookie')?.split(';')[0] ?? null;
  } catch {
    return null;
  }
}

async function main() {
  let tmpDir = null;
  let child = null;
  let baseUrl = EXTERNAL_URL;

  try {
    if (!baseUrl) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-bench-'));
      const tmpDb = path.join(tmpDir, 'bench.sqlite');
      const seedDb = openDatabase(tmpDb);
      try {
        await seed(seedDb);
      } finally {
        seedDb.close();
      }

      const port = await findFreePort();
      baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, ['server.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, PORT: String(port), SQLITE_DB_PATH: tmpDb, NODE_ENV: 'production' },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr.on('data', (chunk) => process.stderr.write(chunk));
      await waitForHealth(baseUrl, child);
    } else {
      await waitForHealth(baseUrl, null);
    }

    const measureRam = CONTAINER_NAME
      ? () => measureDockerStats(CONTAINER_NAME)
      : child
        ? () => measureProcessRam(child.pid)
        : async () => ({ source: 'processus externe sans PID', mib: 0, raw: 'N/A' });

    const dockerLimitMiB = CONTAINER_NAME ? getDockerMemoryLimitMiB(CONTAINER_NAME) : null;
    const cookie = await loginSurfer(baseUrl);

    const targets = [
      { path: '/api/health', auth: false },
      { path: '/api/spots', auth: false },
      { path: '/api/spots/1', auth: false },
      { path: '/api/pollution-types', auth: false },
      { path: '/api/openapi.json', auth: false },
      ...(cookie
        ? [
            { path: '/api/auth/me', auth: true },
            { path: '/api/sessions', auth: true },
          ]
        : []),
    ];

    const idleRam = await measureRam();

    const latencies = [];
    const statusCounts = new Map();
    let errors = 0;
    let nextIndex = 0;
    let completed = 0;
    let midRamPromise = null;
    const midpoint = Math.floor(TOTAL_REQUESTS / 2);

    const start = performance.now();

    async function worker() {
      while (true) {
        const idx = nextIndex++;
        if (idx >= TOTAL_REQUESTS) break;
        const target = targets[idx % targets.length];
        const reqStart = performance.now();
        try {
          const res = await fetch(`${baseUrl}${target.path}`, {
            headers: target.auth && cookie ? { Cookie: cookie } : undefined,
          });
          await res.arrayBuffer();
          statusCounts.set(res.status, (statusCounts.get(res.status) ?? 0) + 1);
          if (!res.ok) errors += 1;
        } catch {
          errors += 1;
        } finally {
          latencies.push(performance.now() - reqStart);
          completed += 1;
          if (completed === midpoint && !midRamPromise) {
            midRamPromise = measureRam();
          }
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    const durationMs = performance.now() - start;

    const midRam = midRamPromise ? await midRamPromise : await measureRam();
    const postRam = await measureRam();

    latencies.sort((a, b) => a - b);
    const avgMs = latencies.reduce((sum, v) => sum + v, 0) / latencies.length;
    const peakMiB = Math.max(idleRam.mib, midRam.mib, postRam.mib);
    const effectiveLimit = dockerLimitMiB ?? LIMIT_MIB;
    const rps = TOTAL_REQUESTS / (durationMs / 1000);

    console.log('=== Mesure de sobriété & test de charge ===');
    console.log(`Cible          : ${baseUrl}${CONTAINER_NAME ? ` (conteneur ${CONTAINER_NAME})` : ''}`);
    console.log(`Node.js        : ${process.version} (${process.platform}/${process.arch})`);
    console.log(`Requêtes       : ${TOTAL_REQUESTS} (${CONCURRENCY} en parallèle, ${targets.length} routes${cookie ? ' incl. auth/sessions' : ''})`);
    console.log(`Durée totale   : ${(durationMs / 1000).toFixed(2)} s`);
    console.log(`Débit          : ${rps.toFixed(1)} req/s`);
    console.log(`Codes HTTP     : ${[...statusCounts.entries()].map(([k, v]) => `${k}:${v}`).join(', ')}`);
    console.log(`Erreurs        : ${errors}`);
    console.log(
      `Latences (ms)  : min=${latencies[0].toFixed(2)} avg=${avgMs.toFixed(2)} p50=${percentile(latencies, 50).toFixed(2)} p95=${percentile(latencies, 95).toFixed(2)} p99=${percentile(latencies, 99).toFixed(2)} max=${latencies[latencies.length - 1].toFixed(2)}`
    );
    console.log(`RAM source     : ${idleRam.source}`);
    console.log(`RAM repos      : ${idleRam.raw}`);
    console.log(`RAM en charge  : ${midRam.raw}`);
    console.log(`RAM post-charge: ${postRam.raw}`);
    console.log(
      `Pic RAM        : ${peakMiB.toFixed(2)} MiB / ${effectiveLimit.toFixed(0)} MiB (${((peakMiB / effectiveLimit) * 100).toFixed(1)} % du plafond)`
    );

    if (errors > 0) {
      throw new Error(`${errors} requête(s) en échec pendant le test de charge.`);
    }
    if (peakMiB > effectiveLimit) {
      throw new Error(`Pic RAM (${peakMiB.toFixed(2)} MiB) supérieur au plafond (${effectiveLimit} MiB).`);
    }
  } finally {
    if (child && child.exitCode === null) {
      child.kill();
      await new Promise((r) => child.once('exit', r));
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
