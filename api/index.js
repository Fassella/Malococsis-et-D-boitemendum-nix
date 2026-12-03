import { flushSentry } from '../Backend/instrument.js';
import { initDatabase } from '../Backend/db/init.js';
import { seed } from '../Backend/db/seed.js';
import { handleRequest } from '../Backend/server.js';
import {
  isBlobSyncEnabled,
  saveAfterMutation,
  shouldPersistMutation,
  syncBeforeRequest,
} from './blob-sync.js';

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
  try {
    if (isBlobSyncEnabled()) {
      return await runSerialized(async () => {
        await syncBeforeRequest();
        return await handleRequest(req, res, {
          beforeSend: async ({ req: r, url, status }) => {
            if (shouldPersistMutation(r, url, status)) {
              await saveAfterMutation();
            }
          },
        });
      });
    }

    await ensureInitialized();
    return await handleRequest(req, res);
  } finally {
    await flushSentry();
  }
}
