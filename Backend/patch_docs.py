# Applique les ajouts de l'API Surfrider à server.js, ROUTES.md, openapi.json, Dockerfile et package.json (idempotent).
import json, sys, os
os.chdir(sys.argv[1])
def rw(p, fn):
    t = open(p, newline='').read(); nl = '\r\n' if '\r\n' in t else '\n'
    u = fn(t.replace('\r\n', '\n'))
    open(p, 'w', newline='').write(u.replace('\n', nl))

def server(t):
    if 'statsRoutes' in t: return t
    t = t.replace("import { slotRoutes } from './slot.js';", "import { slotRoutes } from './slot.js';\nimport { statsRoutes } from './stats.js';")
    assert '  ...slotRoutes,\n' in t
    return t.replace('  ...slotRoutes,\n', '  ...slotRoutes,\n  ...statsRoutes,\n', 1)
rw('server.js', server)

def docker(t):
    if 'stats.js' in t: return t
    assert 'slot.js ' in t
    return t.replace('slot.js ', 'slot.js stats.js ', 1)
rw('Dockerfile', docker)

def pkg(t):
    if 'stats.test.js' in t: return t
    assert 'node slot.test.js"' in t
    return t.replace('node slot.test.js"', 'node slot.test.js && node stats.test.js"')
rw('package.json', pkg)

ROUTES_ADD = """## Espace Surfrider (admin) 🔒

Réservé aux comptes `admin` (403 sinon). Filtres facultatifs sur les deux routes : `?from=AAAA-MM-JJ&to=AAAA-MM-JJ&spot_id=N`.

| Route | Réponse |
|---|---|
| `GET /api/admin/stats` | `{ filters, totals, by_spot, by_pollution_type, symptoms }` |
| `GET /api/admin/export.csv` | fichier CSV (séparateur `;`, UTF-8 avec BOM pour Excel), une ligne par session |

- `totals` : `sessions`, `surfers`, `total_duration_min`, `avg_water_rating`, `sessions_with_pollution`, `sessions_with_symptoms`.
- `by_spot` : `[{ spot_id, name, city, latitude, longitude, sessions, total_duration_min, avg_water_rating, pollutions }]`, du plus fréquenté au moins fréquenté.
- `by_pollution_type` : `[{ type, count }]`. `symptoms` : `[{ symptom, count }]` (texte mis en minuscules).
- CSV : colonnes `id;date;spot;ville;duree_min;note_eau;pollutions;symptomes`, pollutions séparées par `|`. Aucun pseudo ni identifiant de surfeur (anonymisé). Pour un lien de téléchargement : `<a href="/api/admin/export.csv?from=2026-11-01">`.

"""
def routes(t):
    if '/api/admin/stats' in t: return t
    assert '## Divers' in t
    return t.replace('## Divers', ROUTES_ADD + '## Divers', 1)
rw('ROUTES.md', routes)

err = lambda d: {"description": d, "content": {"application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}}}
filters = [
    {"name": "from", "in": "query", "required": False, "schema": {"type": "string", "format": "date"}, "example": "2026-11-01"},
    {"name": "to", "in": "query", "required": False, "schema": {"type": "string", "format": "date"}, "example": "2026-12-31"},
    {"name": "spot_id", "in": "query", "required": False, "schema": {"type": "integer", "minimum": 1}},
]
PATHS = {
    "/api/admin/stats": {"get": {"tags": ["Surfrider"], "summary": "Statistiques agrégées (admin) : totaux, par spot, par type de pollution, symptômes",
        "security": [{"cookieAuth": []}], "parameters": filters,
        "responses": {"200": {"description": "Statistiques", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/AdminStats"}}}},
                      "400": err("Filtre invalide"), "401": err("Non connecté"), "403": err("Réservé aux administrateurs")}}},
    "/api/admin/export.csv": {"get": {"tags": ["Surfrider"], "summary": "Export CSV anonymisé des sessions (admin)",
        "security": [{"cookieAuth": []}], "parameters": filters,
        "responses": {"200": {"description": "Fichier CSV (séparateur ;)", "content": {"text/csv": {"schema": {"type": "string"},
                        "example": "id;date;spot;ville;duree_min;note_eau;pollutions;symptomes\r\n1;2026-11-01;La Grande Plage;Biarritz;60;2;plastique|mousse;otite\r\n"}}},
                      "400": err("Filtre invalide"), "401": err("Non connecté"), "403": err("Réservé aux administrateurs")}}},
}
SCHEMAS = {"AdminStats": {"type": "object", "properties": {
    "filters": {"type": "object", "properties": {"from": {"type": "string", "nullable": True}, "to": {"type": "string", "nullable": True}, "spot_id": {"type": "integer", "nullable": True}}},
    "totals": {"type": "object", "properties": {k: {"type": "integer"} for k in ["sessions", "surfers", "total_duration_min", "sessions_with_pollution", "sessions_with_symptoms"]} | {"avg_water_rating": {"type": "number", "nullable": True, "example": 2.8}}},
    "by_spot": {"type": "array", "items": {"type": "object", "properties": {"spot_id": {"type": "integer"}, "name": {"type": "string"}, "city": {"type": "string"},
        "latitude": {"type": "number", "nullable": True}, "longitude": {"type": "number", "nullable": True}, "sessions": {"type": "integer"},
        "total_duration_min": {"type": "integer"}, "avg_water_rating": {"type": "number", "nullable": True}, "pollutions": {"type": "integer"}}}},
    "by_pollution_type": {"type": "array", "items": {"type": "object", "properties": {"type": {"type": "string"}, "count": {"type": "integer"}}}},
    "symptoms": {"type": "array", "items": {"type": "object", "properties": {"symptom": {"type": "string"}, "count": {"type": "integer"}}}},
}}}
def block(d, prefix):
    return '\n'.join(prefix + l for l in json.dumps(d, ensure_ascii=False, indent=2).split('\n')[1:-1])
def openapi(t):
    if '/api/admin/stats' in t: return t
    assert t.count('"schemas": {\n') == 1 and t.count('"paths": {\n') == 1
    t = t.replace('"schemas": {\n', '"schemas": {\n' + block(SCHEMAS, '    ') + ',\n', 1)
    t = t.replace('"paths": {\n', '"paths": {\n' + block(PATHS, '  ') + ',\n', 1)
    o = json.loads(t)
    if not any(x['name'] == 'Surfrider' for x in o.get('tags', [])):
        i = t.index('"tags": [\n') + len('"tags": [\n')
        t = t[:i] + '    { "name": "Surfrider", "description": "Statistiques et export réservés aux administrateurs" },\n' + t[i:]
    json.loads(t)
    return t
rw('openapi.json', openapi)
print('ok')
