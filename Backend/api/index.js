import { flushSentry } from '../instrument.js';
import { initDatabase } from '../db/init.js';
import { handleRequest } from '../server.js';

let initialized = false;

export default async function handler(req, res) {
  if (!initialized) {
    initDatabase();
    initialized = true;
  }
  try {
    return await handleRequest(req, res);
  } finally {
    await flushSentry();
  }
}
