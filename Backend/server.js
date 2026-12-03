import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initDatabase } from './db/init.js';
import { closeDatabase } from './db/database.js';
import { authRoutes, fail } from './auth.js';
import { spotRoutes } from './spots.js';
import { sessionRoutes } from './sessions.js';

// Ajouter les routes des autres modules ici : { 'MÉTHODE /chemin': async ({ req, body, params }) => ({ status, body, headers }) }
// Un identifiant numérique en fin de chemin s'écrit /:id dans la clé et arrive dans params.id.
const routes = { ...authRoutes, ...spotRoutes, ...sessionRoutes };

const MAX_BODY_BYTES = 10_000;

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) fail(413, 'Requête trop grosse');
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    fail(400, 'JSON invalide');
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const send = (status, data, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    const pathname = req.url.split('?')[0];
    const id = pathname.match(/\/(\d+)$/)?.[1];
    const handler = routes[`${req.method} ${pathname}`] ?? (id && routes[`${req.method} ${pathname.replace(/\d+$/, ':id')}`]);
    if (!handler) return send(404, { error: 'Route inconnue' });
    try {
      const body = req.method === 'GET' ? {} : await readJson(req);
      const result = await handler({ req, body, params: { id: id && Number(id) } });
      send(result.status ?? 200, result.body, result.headers);
    } catch (err) {
      if (err.status) return send(err.status, { error: err.message });
      console.error(err);
      send(500, { error: 'Erreur serveur' });
    }
  });
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  initDatabase();
  const port = Number(process.env.PORT) || 3000;
  const server = createServer().listen(port, () => console.log(`Serveur démarré sur http://localhost:${port}`));
  process.on('SIGINT', () => server.close(() => { closeDatabase(); process.exit(0); }));
}
