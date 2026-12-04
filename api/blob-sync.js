import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { loadDatabaseFromBuffer, serializeDatabase } from '../Backend/db/database.js';
import { initDatabase } from '../Backend/db/init.js';
import { seed } from '../Backend/db/seed.js';

const BLOB_KEY = 'malococsis/database.sqlite';
let lastEtag = null;
let initialized = false;

/**
 * Returns true when running on Vercel with Blob storage credentials available.
 */
export function isBlobSyncEnabled() {
  return Boolean(process.env.VERCEL && process.env.BLOB_READ_WRITE_TOKEN);
}

/**
 * Returns true once this instance has loaded or seeded its SQLite state.
 */
export function isInitialized() {
  return initialized || lastEtag !== null;
}

/**
 * Upload the current serialized SQLite database buffer to private Vercel Blob.
 */
export async function saveAfterMutation() {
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
    }
    throw err;
  }
}

/**
 * Synchronize the singleton SQLite database from Vercel Blob before handling a request.
 */
export async function syncBeforeRequest() {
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
