import { initDatabase } from '../db/init.js';
import { handleRequest } from '../server.js';

let initialized = false;

export default async function handler(req, res) {
  if (!initialized) {
    initDatabase();
    initialized = true;
  }
  return handleRequest(req, res);
}
