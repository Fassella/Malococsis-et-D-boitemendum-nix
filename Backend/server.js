import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initDatabase } from './db/init.js';
import { getDatabase, closeDatabase } from './db/database.js';
import { authRoutes, fail } from './auth.js';
import { spotRoutes } from './spots.js';
import { sessionRoutes } from './sessions.js';
import { tokenRoutes } from './tokens.js';
import { slotRoutes } from './slot.js';
import { statsRoutes } from './stats.js';
import { betRoutes } from './bets.js';
import { rgpdRoutes } from './rgpd.js';
import { getSurfConditions } from './services/surfConditions.js';
import { swaggerRoutes } from './swagger.js';
import { metricsRoutes, recordRequest } from './metrics.js';

// Ajouter les routes des autres modules ici : { 'MÉTHODE /chemin': async ({ req, body, url, params }) => ({ status, body, headers }) }
// Un identifiant numérique en fin de chemin s'écrit /:id dans la clé et arrive dans params.id. Doc : ROUTES.md
const routes = {
  ...authRoutes,
  ...spotRoutes,
  ...sessionRoutes,
  ...tokenRoutes,
  ...slotRoutes,
  ...statsRoutes,
  ...betRoutes,
  ...rgpdRoutes,
  ...swaggerRoutes,
  ...metricsRoutes,

  'GET /': async () => ({
    body: { name: 'Backend API', status: 'running', endpoints: Object.keys(routes), doc: '/api/docs' },
  }),

  'GET /api/health': async () => {
    getDatabase().prepare('SELECT 1 AS ok').get();
    return {
      body: {
        status: 'ok',
        database: 'connected',
        uptimeSeconds: Math.floor(process.uptime()),
      },
    };
  },

  'GET /api/conditions': async ({ url }) => ({
    body: await getSurfConditions({
      place: url.searchParams.get('place'),
      lat: url.searchParams.get('lat'),
      lon: url.searchParams.get('lon'),
    }),
  }),
};

const MAX_BODY_BYTES = 10_000;

function asObject(value) {
  // Les handlers lisent body.xxx : un tableau, null ou un nombre ferait planter la route.
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Le corps doit être un objet JSON');
  return value;
}

function parseJson(text) {
  if (!text) return {};
  try {
    return asObject(JSON.parse(text));
  } catch (err) {
    if (err.status) throw err;
    fail(400, 'JSON invalide');
  }
}

async function readJson(req) {
  // Sur Vercel, le corps est déjà lu et posé dans req.body.
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return parseJson(req.body);
    return req.body === null ? {} : asObject(req.body);
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length; // en octets, pas en caractères
    if (size > MAX_BODY_BYTES) fail(413, 'Requête trop grosse (10 Ko maximum)');
    chunks.push(chunk);
  }
  return parseJson(Buffer.concat(chunks).toString('utf8'));
}

function corsHeaders(req) {
  const origin = req.headers?.origin;
  return {
    ...(origin
      ? {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Credentials': 'true',
        }
      : { 'Access-Control-Allow-Origin': '*' }),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export async function handleRequest(req, res) {
  const startNs = process.hrtime.bigint();
  const cors = corsHeaders(req);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    res.end();
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  const id = url.pathname.match(/\/(\d+)$/)?.[1];
  const exactKey = `${req.method} ${url.pathname}`;
  const paramPath = id ? url.pathname.replace(/\d+$/, ':id') : null;
  const paramKey = paramPath ? `${req.method} ${paramPath}` : null;
  const handler = routes[exactKey] ?? (paramKey && routes[paramKey]);
  const matchedRoute = routes[exactKey]
    ? url.pathname
    : paramKey && routes[paramKey]
      ? paramPath
      : 'unmatched';

  const send = (status, data, headers = {}, raw = undefined) => {
    recordRequest({
      method: req.method,
      route: matchedRoute,
      status,
      durationSeconds: Number(process.hrtime.bigint() - startNs) / 1e9,
    });
    if (raw !== undefined) {
      res.writeHead(status, { ...cors, ...headers });
      res.end(raw);
      return;
    }
    const baseHeaders =
      data === undefined
        ? cors
        : { 'Content-Type': 'application/json; charset=utf-8', ...cors };
    res.writeHead(status, { ...baseHeaders, ...headers });
    res.end(data === undefined ? undefined : JSON.stringify(data));
  };

  try {
    const url = new URL(req.url, 'http://localhost');
    const id = url.pathname.match(/\/(\d+)$/)?.[1];
    const handler =
      routes[`${req.method} ${url.pathname}`] ?? (id && routes[`${req.method} ${url.pathname.replace(/\d+$/, ':id')}`]);
    if (!handler) {
      const otherMethod = Object.keys(routes).some((key) => key.endsWith(` ${url.pathname}`));
      return send(otherMethod ? 405 : 404, { error: otherMethod ? 'Méthode non autorisée' : 'Route inconnue' });
    }
    if (id !== undefined && !Number.isSafeInteger(Number(id))) fail(404, 'Ressource introuvable');

    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readJson(req);
    const result = await handler({ req, body, url, params: { id: id && Number(id) } });
    send(result.status ?? 200, result.body, result.headers, result.raw);
  } catch (err) {
    // Réponse toujours en JSON, jamais de stack trace envoyée au client.
    if (res.headersSent) return res.destroy();
    if (err.status) return send(err.status, { error: err.message });
    if (err.code?.startsWith('SQLITE_CONSTRAINT')) return send(409, { error: 'Conflit avec des données existantes' });
    if (err instanceof TypeError && err.code === 'ERR_INVALID_URL') return send(400, { error: 'URL invalide' });
    console.error(err);
    send(500, { error: 'Erreur serveur' });
  }
}

export function createServer() {
  return http.createServer(handleRequest);
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain && !process.env.VERCEL) {
  initDatabase();
  const port = Number(process.env.PORT) || 3000;
  const server = createServer().listen(port, () => console.log(`Serveur démarré sur http://localhost:${port}`));
  process.on('SIGINT', () => server.close(() => { closeDatabase(); process.exit(0); }));
}
