import { flushSentry } from '../Backend/instrument.js';
import { initDatabase } from '../Backend/db/init.js';
import { seed } from '../Backend/db/seed.js';
import { handleRequest } from '../Backend/server.js';
import {
  isBlobSyncEnabled,
  isInitialized,
  saveAfterMutation,
  shouldPersistMutation,
  syncBeforeRequest,
} from './blob-sync.js';

const FAST_METRICS_PATHS = new Set([
  '/metrics',
  '/monitoring',
  '/api/monitoring',
  '/api/telemetry/front',
  '/api/health',
]);

// Nombre d'essais quand une autre instance a sauvegardé la base pendant la requête.
const MAX_ATTEMPTS = 4;

let initPromise = null;
let requestQueue = Promise.resolve();

async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      initDatabase();
      await seed();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function runSerialized(fn) {
  const next = requestQueue.then(fn, fn);
  requestQueue = next.catch(() => {});
  return next;
}

export default async function handler(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  const isFastPath = FAST_METRICS_PATHS.has(pathname);

  try {
    if (isBlobSyncEnabled()) {
      if (isFastPath) {
        if (!isInitialized()) {
          await runSerialized(async () => {
            if (!isInitialized()) await syncBeforeRequest();
          });
        }
        return await handleRequest(req, res);
      }

      return await runSerialized(async () => {
        for (let attempt = 1; ; attempt++) {
          await syncBeforeRequest();
          try {
            return await handleRequest(req, res, {
              beforeSend: async ({ req: r, url, status }) => {
                if (shouldPersistMutation(r, url, status)) {
                  await saveAfterMutation();
                }
              },
            });
          } catch (err) {
            if (!err.retryRequest) throw err;
            if (attempt >= MAX_ATTEMPTS) {
              res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ error: 'Trop de joueurs en même temps, réessayez.' }));
              return;
            }
          }
        }
      });
    }

    await ensureInitialized();
    return await handleRequest(req, res);
  } finally {
    if (!isFastPath) {
      await flushSentry();
    }
  }
}
