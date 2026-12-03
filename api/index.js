import { flushSentry } from '../Backend/instrument.js';
import { initDatabase } from '../Backend/db/init.js';
import { seed } from '../Backend/db/seed.js';
import { handleRequest } from '../Backend/server.js';

let initPromise = null;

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

export default async function handler(req, res) {
  await ensureInitialized();
  try {
    return await handleRequest(req, res);
  } finally {
    await flushSentry();
  }
}
