import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { gunzipSync, gzipSync } from 'node:zlib';
import { loadDatabaseFromBuffer, serializeDatabase } from '../Backend/db/database.js';
import { initDatabase } from '../Backend/db/init.js';
import { seed } from '../Backend/db/seed.js';

const BLOB_KEY = 'malococsis/database.sqlite';
const REDIS_DATA_KEY = 'malococsis:db:gz';
const REDIS_VER_KEY = 'malococsis:db:ver';

let lastEtag = null;
let lastVersion = null;
let initialized = false;
let remoteDisabled = false;

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

function isFatalRemoteError(err) {
  const msg = String(err?.message || err || '');
  const status = err?.status ?? err?.statusCode;
  return (
    status === 401 ||
    status === 403 ||
    status === 429 ||
    /\b(401|403|429)\b|forbidden|suspended|quota|unauthorized|accessdenied/i.test(msg) ||
    err?.name === 'BlobAccessError' ||
    err?.name === 'BlobStoreSuspendedError'
  );
}

async function ensureLocalFallback(err) {
  if (!remoteDisabled) {
    remoteDisabled = true;
    console.warn('[storage] Remote sync disabled, falling back to local SQLite:', err?.message || err);
  }
  if (!initialized) {
    initDatabase();
    await seed();
    initialized = true;
  }
}

/**
 * Returns true when running on Vercel with an active remote storage backend (Redis or Blob).
 */
export function isBlobSyncEnabled() {
  return Boolean(process.env.VERCEL && !remoteDisabled && (getRedisConfig() || process.env.BLOB_READ_WRITE_TOKEN));
}

/**
 * Returns true once this instance has loaded or seeded its SQLite state.
 */
export function isInitialized() {
  return initialized || lastEtag !== null || lastVersion !== null;
}

async function redisPipeline(commands) {
  const cfg = getRedisConfig();
  if (!cfg) throw new Error('Upstash Redis not configured');
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const err = new Error(`Upstash Redis HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('Invalid Upstash Redis pipeline response');
  for (const item of data) {
    if (item?.error) throw new Error(`Upstash Redis error: ${item.error}`);
  }
  return data.map((item) => item?.result ?? null);
}

const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[2])
if ARGV[2] ~= '' and cur and cur ~= ARGV[2] then return 0 end
redis.call('SET', KEYS[1], ARGV[1])
return redis.call('INCR', KEYS[2])
`.trim();

async function saveToRedis() {
  const gzBase64 = gzipSync(serializeDatabase()).toString('base64');
  const [res] = await redisPipeline([
    ['EVAL', CAS_SCRIPT, 2, REDIS_DATA_KEY, REDIS_VER_KEY, gzBase64, lastVersion ?? ''],
  ]);
  if (Number(res) === 0) {
    lastVersion = null;
    const conflict = new Error('Upstash Redis concurrent write conflict');
    conflict.retryRequest = true;
    throw conflict;
  }
  lastVersion = String(res);
}

async function syncFromRedis() {
  const [ver] = await redisPipeline([['GET', REDIS_VER_KEY]]);
  if (ver !== null && initialized && String(ver) === lastVersion) {
    return;
  }
  const [b64] = await redisPipeline([['GET', REDIS_DATA_KEY]]);
  if (!b64) {
    initDatabase();
    await seed();
    await saveToRedis();
    initialized = true;
    return;
  }
  const buf = gunzipSync(Buffer.from(b64, 'base64'));
  loadDatabaseFromBuffer(buf);
  initDatabase();
  lastVersion = ver !== null ? String(ver) : '0';
  initialized = true;
}

/**
 * Persist the serialized SQLite database buffer to Upstash Redis or private Vercel Blob.
 */
export async function saveAfterMutation() {
  if (remoteDisabled) return;

  if (getRedisConfig()) {
    try {
      await saveToRedis();
    } catch (err) {
      if (err?.retryRequest) throw err;
      await ensureLocalFallback(err);
    }
    return;
  }

  const buf = serializeDatabase();
  try {
    const blob = await put(BLOB_KEY, buf, {
      access: 'private',
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: 'application/x-sqlite3',
      // Écriture conditionnelle : si une autre instance a sauvegardé depuis notre lecture,
      // on refuse d'écraser ses changements (sinon ses gains de jetons étaient perdus).
      ...(lastEtag ? { ifMatch: lastEtag } : {}),
    });
    lastEtag = blob.etag || null;
  } catch (err) {
    if (err instanceof BlobPreconditionFailedError) {
      lastEtag = null; // le prochain sync recharge toute la base
      err.retryRequest = true; // api/index.js rejoue la requête sur la base à jour
      throw err;
    }
    await ensureLocalFallback(err);
  }
}

/**
 * Synchronize the singleton SQLite database from Upstash Redis or Vercel Blob before handling a request.
 */
export async function syncBeforeRequest() {
  if (remoteDisabled) {
    await ensureLocalFallback();
    return;
  }

  if (getRedisConfig()) {
    try {
      await syncFromRedis();
    } catch (err) {
      await ensureLocalFallback(err);
    }
    return;
  }

  try {
    const res = await get(BLOB_KEY, {
      access: 'private',
      useCache: false,
      ...(lastEtag ? { ifNoneMatch: lastEtag } : {}),
    });

    if (res === null) {
      initDatabase();
      await seed();
      await saveAfterMutation();
      initialized = true;
      return;
    }

    if (res.statusCode === 304) {
      initialized = true;
      return;
    }

    const buf = Buffer.from(await new Response(res.stream).arrayBuffer());
    loadDatabaseFromBuffer(buf);
    initDatabase();
    lastEtag = res.blob.etag;
    initialized = true;
  } catch (err) {
    await ensureLocalFallback(err);
  }
}

/**
 * Determine whether a completed request mutated persistent SQLite state.
 */
export function shouldPersistMutation(req, url, status) {
  return (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    status >= 200 &&
    status < 300 &&
    url.pathname !== '/api/auth/login' &&
    url.pathname !== '/api/auth/logout'
  );
}
