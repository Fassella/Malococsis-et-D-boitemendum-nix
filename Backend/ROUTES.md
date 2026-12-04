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
| `POST /api/auth/register` | `{ "username", "password", "captcha" }` (voir Captcha) | 201 `{ id, username, role }` + cookie |
| `POST /api/auth/login` | `{ "username", "password" }` | 200 `{ id, username, role }` + cookie |
| `POST /api/auth/logout` | | 204, cookie effacé |
| `GET /api/auth/me` 🔒 | | 200 `{ id, username, role }` |

- `username` : 3 à 30 caractères, lettres, chiffres, `.` `_` `-`. Unique sans tenir compte des majuscules.
- `password` : 8 caractères minimum.
- `role` : `surfer` ou `admin`.

## Captcha de l'inscription

L'inscription exige un captcha résolu. Deux formats, au choix de l'utilisateur :

| Route | Réponse |
|---|---|
| `GET /api/captcha` | un labyrinthe à afficher en canvas (voir ci-dessous) |
| `GET /api/captcha?type=question` | alternative accessible : `{ id, type: "question", question, expires_in }` |

Chaque captcha a un `id` **à usage unique** qui expire après **5 minutes** (`expires_in` en secondes). Il est consommé à la première tentative, réussie ou non : après un refus (400), redemandez-en un nouveau avant de réessayer.

**Labyrinthe** : `{ id, type: "maze", width: 8, height: 8, grid, walls: { top: 1, right: 2, bottom: 4, left: 8 }, start: [0, 0], end: [7, 7], expires_in: 300 }`

- `grid[y][x]` (ligne `y`, colonne `x`, origine en haut à gauche) est un nombre dont les bits indiquent les murs de la case : `grid[y][x] & 1` mur en haut, `& 2` à droite, `& 4` en bas, `& 8` à gauche.
- Le joueur part de `start` (en haut à gauche) et doit atteindre `end` (en bas à droite). Il n'y a qu'un seul chemin.
- Le front envoie `path` : la liste des cases parcourues `[[x, y], ...]`, de `start` à `end`, chaque case voisine de la précédente (haut, bas, gauche, droite, pas de diagonale) sans traverser de mur. Les retours en arrière sont acceptés, 500 cases maximum.

Exemple de dessin en canvas, avec `c` la taille d'une case en pixels :

```js
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const w = grid[y][x];
  if (w & 1) line(x*c, y*c, (x+1)*c, y*c);         // haut
  if (w & 2) line((x+1)*c, y*c, (x+1)*c, (y+1)*c); // droite
  if (w & 4) line(x*c, (y+1)*c, (x+1)*c, (y+1)*c); // bas
  if (w & 8) line(x*c, y*c, x*c, (y+1)*c);         // gauche
}
```

**Question** : `question` est une addition écrite en toutes lettres (« Combien font trois plus quatre ? »). La réponse est acceptée en chiffres (`"7"`) ou en lettres (`"sept"`).

**Envoi avec l'inscription** :

```json
{ "username": "vague42", "password": "motdepasse", "captcha": { "id": "…", "path": [[0,0],[0,1],[1,1]] } }
{ "username": "vague42", "password": "motdepasse", "captcha": { "id": "…", "answer": "sept" } }
```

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

## Pachinko

La bille rebondit sur 12 rangées de clous (gauche ou droite à pile ou face, tiré par le serveur) et tombe dans une des 13 cases. Gain d'une bille = mise × multiplicateur de la case, arrondi à l'entier inférieur. RTP théorique ~95,3 %. Jeu fictif : jetons virtuels.

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/pachinko` | | `{ rows, multipliers, rtp, minBet, maxBalls, disclaimer }` |
| `POST /api/pachinko/drop` 🔒 | `{ "bet": 5, "balls": 3 }` (`balls` de 1 à 100, 1 par défaut) | `{ bet, balls, cost, drops: [{ path, slot, multiplier, win }], totalWin, balance, rankPointsEarned, rank }` |

`path` liste les 12 rebonds (0 = gauche, 1 = droite) pour que le front anime la bille ; `slot` = nombre de 1. Seules les cases ×2 et plus donnent des points Ranked.

Anti-spam (machine à sous et pachinko ensemble) : 30 parties d'affilée, puis 4 par seconde et par joueur. Au-delà : `429 { error }`.

## Blackjack, grosse vague, traversée, course de canards

Jeux fictifs en jetons virtuels. Mise : entier de 1 à 1 000 000. Le serveur tire tout (cartes, point de chute, couloirs, ordre d'arrivée) ; le front n'anime que le résultat. Les parties en plusieurs coups sont gardées en base (table `casino_rounds`, une par joueur et par jeu, effacée en fin de partie) car sur Vercel deux requêtes peuvent tomber sur deux instances. Relancer une partie abandonnée la perd (la mise était déjà débitée). Le `GET` de chaque jeu renvoie ses règles et, si on est connecté, `round` : la partie en cours, pour la reprendre après un rechargement.

Toute fin de partie renvoie `{ win, balance, rankPointsEarned, rank, disclaimer }` en plus des champs du jeu. Points Ranked seulement si le gain vaut au moins 2 × la mise. Mouvements de jetons : raison `slot` (affichée « Casino »).

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/blackjack` | | `{ minBet, maxBet, dealerStandsOn, blackjackPays, round }` |
| `POST /api/blackjack/deal` 🔒 | `{ "bet": 10 }` | main : `{ status: "playing" \| "done", bet, staked, player, playerTotal, dealer, dealerTotal, canDouble, balance }` |
| `POST /api/blackjack/hit` 🔒 | | main (terminée d'office à 21 ou plus) |
| `POST /api/blackjack/stand` 🔒 | | main terminée + `result` |
| `POST /api/blackjack/double` 🔒 | | main terminée + `result` (mise doublée, une carte) |
| `GET /api/crash` | | `{ growth, maxMultiplier, rtp, round: { status: "riding", elapsedMs, multiplier } \| { status: "crashed", crashPoint } \| null }` |
| `POST /api/crash/start` 🔒 | `{ "bet": 10 }` | `{ status: "riding", bet, elapsedMs, multiplier, balance }` |
| `POST /api/crash/cashout` 🔒 | | `{ status: "cashed", multiplier, crashPoint, win, ... }` ou `{ status: "crashed", crashPoint, crashAtMs, win: 0, ... }` |
| `GET /api/crossing` | | `{ lanes, survivePct, multipliers, rtp, round }` |
| `POST /api/crossing/start` 🔒 | `{ "bet": 10 }` | `{ status: "playing", bet, lane: 0, multiplier, nextMultiplier, cashout, balance }` |
| `POST /api/crossing/step` 🔒 | | `playing` (couloir franchi), `hit` (+ `hitLane`, mise perdue) ou `cashed` (10e couloir) |
| `POST /api/crossing/cashout` 🔒 | | `{ status: "cashed", lane, multiplier, win, ... }` (400 si aucun couloir franchi) |
| `GET /api/duckrace` | | `{ ducks: [{ id, name, color }], payout, rtp }` |
| `POST /api/duckrace/race` 🔒 | `{ "bet": 10, "duck": 2 }` | `{ bet, duck, order, winner, win, balance, ... }` |

- **Blackjack** : sabot sans fin (chaque carte tirée parmi 52), couleurs `coquillage`, `vague`, `etoile`, `ancre`. La banque tire jusqu'à 16 et reste sur tous les 17. Blackjack payé 3 pour 2 (gain 2,5 × la mise), victoire 2 ×, égalité mise rendue. Doubler seulement sur 2 cartes. Pas de split ni d'assurance. Tant que la main est en cours, `dealer` ne contient que la carte visible. `result` : `blackjack`, `win`, `dealer-bust`, `push`, `lose`, `bust`.
- **Grosse vague** (crash) : multiplicateur = e^(0,12 × secondes) arrondi au centième inférieur (×2 vers 5,8 s, ×10 vers 19 s). Point de chute tiré au départ : P(chute après ×m) = 0,96 / m, plafonné à ×100 ; 4 % des vagues tombent à ×1,00. L'heure du serveur fait foi à l'encaissement. Le front interroge `GET /api/crash` une fois par seconde pour savoir si la vague est tombée (lecture seule).
- **Traversée de la tortue** : 10 couloirs, 75 % de chances de passer chacun, multiplicateur après k couloirs = 0,96 / 0,75^k (×1,28 → ×17,04). Le 10e couloir encaisse d'office.
- **Course de canards** : 6 canards, ordre d'arrivée tiré au hasard ; le bon canard paie 5,7 × la mise (RTP 95 %).

Anti-spam : chaque coup (distribuer, carte, avancer, encaisser…) compte comme une partie, sauf le `GET /api/crash` de suivi.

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

## Labyrinthe des portes

Jeu fictif en jetons virtuels, aucun argent réel. Le joueur ouvre des portes pour trouver la sortie ; chaque porte rapporte (ou coûte) des points. En fin de partie, le score devient des jetons utilisables au casino : **1 jeton pour 25 points, 40 au maximum par partie et 120 par jour** (le score est calculé par le navigateur, le plafond limite la triche).

| Route | Corps | Réponse |
|---|---|---|
| `POST /api/maze/score` 🔒 | `{ "name": "vague42", "score": 300, "doors": 6, "timeMs": 90000, "finished": true }` | 201 `{ tokensEarned, balance, rank }` |
| `GET /api/maze/leaderboard?board=score` | | les 10 meilleures parties `[{ name, score, doors, timeMs, date }]` |

- `name` : 1 à 20 caractères (pseudo de jeu affiché au classement). `score` : entier de -999 à 2000. `doors` : 0 à 40. `timeMs` : 0 à 160000. `finished` : booléen (une sortie en moins de 20 s ne compte pas comme sortie).
- `board` : `score` (défaut), `time` (sorties les plus rapides) ou `doors` (le plus de portes ouvertes).
- Les jetons gagnés apparaissent dans `GET /api/tokens` avec `reason: "bonus"`. Les scores sont dans l'export RGPD (`maze_scores`) et effacés avec le compte.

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
