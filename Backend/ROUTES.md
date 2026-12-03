# Routes de l'API

Toutes les routes répondent en JSON. En cas d'erreur : `{ "error": "message lisible" }` avec le code HTTP qui va bien.
Les routes marquées 🔒 demandent d'être connecté : le cookie `sid` est posé par `register` ou `login`. Côté front, utilisez `fetch(url, { credentials: 'include' })` ou `same-origin`, sinon le cookie n'est pas envoyé.

| Code | Sens |
|---|---|
| 200 / 201 / 204 | OK / créé / OK sans contenu |
| 400 | données invalides (le message dit lequel), JSON mal formé, ou corps qui n'est pas un objet JSON |
| 401 | pas connecté, ou mauvais identifiants |
| 404 | route ou ressource introuvable |
| 405 | la route existe mais pas avec cette méthode (ex. `DELETE /api/spots`) |
| 409 | conflit : pseudo déjà pris, pari déjà résolu... |
| 413 | corps de requête de plus de 10 Ko |
| 500 | erreur interne : message générique, le détail reste dans les logs du serveur |

## Compte

| Route | Corps | Réponse |
|---|---|---|
| `POST /api/auth/register` | `{ "username", "password" }` | 201 `{ id, username, role }` + cookie |
| `POST /api/auth/login` | `{ "username", "password" }` | 200 `{ id, username, role }` + cookie |
| `POST /api/auth/logout` | | 204, cookie effacé |
| `GET /api/auth/me` 🔒 | | 200 `{ id, username, role }` |

- `username` : 3 à 30 caractères, lettres, chiffres, `.` `_` `-`. Unique sans tenir compte des majuscules.
- `password` : 8 caractères minimum.
- `role` : `surfer` ou `admin`.

## Spots

| Route | Réponse |
|---|---|
| `GET /api/spots` | `[{ id, name, city, latitude, longitude, sessions_count, avg_water_rating }]`, triés par nom |
| `GET /api/spots/:id` | le spot + `pollutions: [{ type, count }]` |

`avg_water_rating` vaut `null` s'il n'y a aucune note.

## Sessions de surf

| Route | Réponse |
|---|---|
| `GET /api/pollution-types` | `["plastique", "hydrocarbures", "eaux_usees", "algues", "mousse", "odeur", "autre"]` |
| `POST /api/sessions` 🔒 | 201, la session créée |
| `GET /api/sessions` 🔒 | mes sessions, les plus récentes d'abord |
| `GET /api/sessions/:id` 🔒 | une de mes sessions (404 si elle est à quelqu'un d'autre, sauf pour un admin) |

Corps de `POST /api/sessions` :

```json
{
  "spot_id": 1,
  "date": "2026-12-01",
  "duration_min": 90,
  "water_rating": 2,
  "symptoms": "otite",
  "pollutions": ["plastique", "mousse"]
}
```

- `spot_id`, `date` (AAAA-MM-JJ, pas dans le futur) et `duration_min` (1 à 1440) sont obligatoires.
- `water_rating` (1 très sale à 5 très propre), `symptoms` (500 caractères max) et `pollutions` sont facultatifs.
- Chaque session créée rapporte **10 jetons** (champ `tokens_earned` de la réponse), crédités dans la même transaction que l'enregistrement.

Une session renvoyée ressemble à :

```json
{
  "id": 1, "user_id": 1, "spot_id": 1, "spot_name": "La Grande Plage", "city": "Biarritz",
  "date": "2026-12-01", "duration_min": 90, "water_rating": 2, "symptoms": "otite",
  "created_at": "2026-12-03 18:10:00", "pollutions": ["plastique", "mousse"]
}
```

## Jetons et machine à sous

Jetons virtuels uniquement, aucun argent réel. Chaque nouveau compte reçoit 100 jetons de bienvenue, puis 10 jetons par session déclarée.

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/tokens` 🔒 | | `{ balance, history: [{ amount, reason, created_at }] }` (20 derniers mouvements) |
| `GET /api/slot` | | `{ symbols, paytable, pair, minBet, maxBet, disclaimer }` pour afficher la machine |
| `POST /api/slot/spin` 🔒 | `{ "bet": 10 }` (1 à 100) | `{ reels: ["phoque","phoque","vague"], bet, win, balance, disclaimer }` |

Gains : 3 symboles identiques = mise × `paytable[symbole]` (phoque ×50, dauphin ×20, planche ×10, autres ×5). 2 identiques = mise remboursée. Sinon 0. Solde insuffisant : 400.

## Espace Surfrider (admin) 🔒

Réservé aux comptes `admin` (403 sinon). Filtres facultatifs sur les deux routes : `?from=AAAA-MM-JJ&to=AAAA-MM-JJ&spot_id=N`.

| Route | Réponse |
|---|---|
| `GET /api/admin/stats` | `{ filters, totals, by_spot, by_pollution_type, symptoms }` |
| `GET /api/admin/export.csv` | fichier CSV (séparateur `;`, UTF-8 avec BOM pour Excel), une ligne par session |

- `totals` : `sessions`, `surfers`, `total_duration_min`, `avg_water_rating`, `sessions_with_pollution`, `sessions_with_symptoms`.
- `by_spot` : `[{ spot_id, name, city, latitude, longitude, sessions, total_duration_min, avg_water_rating, pollutions }]`, du plus fréquenté au moins fréquenté.
- `by_pollution_type` : `[{ type, count }]`. `symptoms` : `[{ symptom, count }]` (texte mis en minuscules).
- CSV : colonnes `id;date;spot;ville;duree_min;note_eau;pollutions;symptomes`, pollutions séparées par `|`. Aucun pseudo ni identifiant de surfeur (anonymisé). Pour un lien de téléchargement : `<a href="/api/admin/export.csv?from=2026-11-01">`.

## Paris sur la qualité de l'eau

Jeu fictif en jetons virtuels, aucun argent réel. On parie qu'un spot sera `propre` ou `polluee`. La mise (1 à 100) est débitée tout de suite.

**Résolution automatique** : dès que **3 sessions** ont été déclarées sur le spot depuis le pari. Une session compte comme polluée si elle signale au moins une pollution ou une note d'eau de 1 ou 2. Si au moins la moitié des sessions sont polluées, le résultat est `polluee`, sinon `propre`. Pari gagné = **2 × la mise** créditée.

| Route | Corps | Réponse |
|---|---|---|
| `POST /api/bets` 🔒 | `{ "spot_id": 1, "prediction": "polluee", "amount": 20 }` | 201, le pari + `balance` |
| `GET /api/bets` 🔒 | | `{ bets: [...], disclaimer }`, les plus récents d'abord |
| `POST /api/admin/resolve-bet/:id` 🔒 admin | `{ "outcome": "propre" }` (facultatif) | le pari résolu + `outcome` |

Un pari : `{ id, spot_id, spot_name, city, prediction, amount, status: "en_cours" | "gagne" | "perdu", payout, sessions_counted, sessions_needed, created_at, resolved_at }`.
La route admin sert à la démo : sans `outcome`, elle applique la règle aux sessions déjà déclarées (400 s'il n'y en a aucune). 409 si le pari est déjà résolu.

## Mes données (RGPD)

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/me/export` 🔒 | | fichier JSON à télécharger : `{ exported_at, account, sessions, tokens, bets }` |
| `DELETE /api/me` 🔒 | `{ "password": "..." }` | 204, compte supprimé et cookie effacé |

- L'export contient tout ce qui concerne l'utilisateur connecté, sans le hash du mot de passe. Lien direct possible : `<a href="/api/me/export">`.
- La suppression demande le mot de passe (401 s'il est faux, 400 s'il manque). Elle efface en cascade les sessions, pollutions, jetons et paris, déconnecte tous les appareils du compte et libère le pseudo.

## Divers

| Route | Réponse |
|---|---|
| `GET /` | nom de l'API et liste de toutes les routes |
| `GET /api/docs` (alias `/docs`) | interface interactive Swagger UI |
| `GET /api/openapi.json` (alias `/openapi.json`) | spécification OpenAPI 3.0.3 en JSON |
| `GET /api/health` | `{ status, database, uptimeSeconds }` : état du serveur et de SQLite |
| `GET /api/conditions?place=Biarritz` (ou `?lat=43.48&lon=-1.56`) | vagues, houle, température de l'eau, vent et météo via Open-Meteo (cache 15 min) |

## Ajouter une route

Dans un fichier de module, exportez un objet `{ 'MÉTHODE /api/chemin': async ({ req, body, url, params }) => ({ status, body, headers }) }` et ajoutez-le à `routes` dans `server.js`. Un id numérique en fin de chemin s'écrit `/:id` et arrive dans `params.id`. `currentUser(req)` (de `auth.js`) donne l'utilisateur connecté ou `null`, et `fail(400, 'message')` renvoie une erreur. Pensez à mettre ce fichier à jour.
