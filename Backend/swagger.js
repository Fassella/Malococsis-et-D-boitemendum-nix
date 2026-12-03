import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENAPI_PATH = path.join(__dirname, 'openapi.json');

const openApiSpec = JSON.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));

const swaggerHtml = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Surfrider API — Swagger UI</title>
    <link
      rel="stylesheet"
      href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"
    />
    <style>
      html { box-sizing: border-box; overflow-y: scroll; }
      *, *:before, *:after { box-sizing: inherit; }
      body { margin: 0; background: #fafafa; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.onload = () => {
        window.ui = SwaggerUIBundle({
          url: '/api/openapi.json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          persistAuthorization: true,
          requestInterceptor: (req) => {
            req.credentials = 'include';
            return req;
          },
        });
      };
    </script>
  </body>
</html>
`;

const serveDocs = async () => ({
  raw: swaggerHtml,
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
});

const serveSpec = async () => ({ body: openApiSpec });

export const swaggerRoutes = {
  'GET /api/openapi.json': serveSpec,
  'GET /openapi.json': serveSpec,
  'GET /api/docs': serveDocs,
  'GET /docs': serveDocs,
};
