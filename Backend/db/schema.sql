-- Schéma SQLite de l'appli Surfrider (Nuit de l'Info 2026).
-- RGPD : on ne stocke qu'un pseudonyme et un mot de passe haché, aucun e-mail ni nom réel.
-- Supprimer un compte efface en cascade ses sessions, pollutions, jetons et paris.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 30),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'surfer' CHECK (role IN ('surfer', 'admin')),
  slot_streak INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS spots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  latitude REAL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude BETWEEN -180 AND 180),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spot_id INTEGER NOT NULL REFERENCES spots(id) ON DELETE RESTRICT,
  date TEXT NOT NULL,                        -- format AAAA-MM-JJ
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 1 AND 1440),
  water_rating INTEGER CHECK (water_rating BETWEEN 1 AND 5), -- ressenti de l'eau : 1 très sale, 5 très propre
  symptoms TEXT,                             -- texte libre facultatif (otite, irritation...)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_spot_date ON sessions(spot_id, date);

-- Une ligne par type de pollution observé pendant une session.
CREATE TABLE IF NOT EXISTS session_pollutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('plastique', 'hydrocarbures', 'eaux_usees', 'algues', 'mousse', 'odeur', 'autre')),
  UNIQUE (session_id, type)
);

-- Jetons virtuels, aucun argent réel. Le solde d'un utilisateur est SUM(amount).
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount <> 0), -- positif = gain, négatif = mise
  reason TEXT NOT NULL CHECK (reason IN ('session', 'slot', 'bet', 'bonus')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id);

-- Paris en jetons sur la qualité de l'eau d'un spot.
CREATE TABLE IF NOT EXISTS bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spot_id INTEGER NOT NULL REFERENCES spots(id) ON DELETE RESTRICT,
  prediction TEXT NOT NULL CHECK (prediction IN ('propre', 'polluee')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'en_cours' CHECK (status IN ('en_cours', 'gagne', 'perdu')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id);

-- Labyrinthe des portes : une ligne par partie. Les jetons gagnés vont dans tokens (reason 'bonus').
CREATE TABLE IF NOT EXISTS maze_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                        -- pseudo affiché au classement (20 caractères max)
  score INTEGER NOT NULL,
  doors INTEGER NOT NULL CHECK (doors >= 0),  -- portes ouvertes pendant la partie
  time_ms INTEGER NOT NULL CHECK (time_ms >= 0),
  finished INTEGER NOT NULL CHECK (finished IN (0, 1)),
  tokens_earned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_maze_scores_user ON maze_scores(user_id);

-- Points de classement (Ranked) : la somme donne le score du joueur.
CREATE TABLE IF NOT EXISTS rank_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL CHECK (points > 0),
  source TEXT NOT NULL CHECK (source IN ('session', 'slot', 'bet', 'bonus')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rank_points_user ON rank_points(user_id);

-- Parties en cours des jeux en plusieurs coups (blackjack, traversée, grosse vague), voir rounds.js.
-- Une ligne par joueur et par jeu, effacée à la fin de la partie. state : JSON propre à chaque jeu.
CREATE TABLE IF NOT EXISTS casino_rounds (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game TEXT NOT NULL CHECK (game IN ('blackjack', 'crossing', 'crash', 'clams')),
  state TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game)
);

-- Mesure d'audience interne exemptée CNIL : uniquement chemin normalisé et compteurs agrégés (0 IP, 0 cookie, 0 user_id).
CREATE TABLE IF NOT EXISTS audience_daily (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  last_hit_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, page)
);

CREATE TABLE IF NOT EXISTS audience_recent (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page TEXT NOT NULL,
  visited_at TEXT NOT NULL DEFAULT (datetime('now'))
);
