import crypto from 'node:crypto';
import { fail } from './auth.js';

/*
 * Captcha de l'inscription : un labyrinthe (affiché en canvas par le front) ou, en alternative accessible, une question.
 * Chaque captcha a un id à usage unique et expire après 5 minutes.
 *
 * Labyrinthe : grid[y][x] est un nombre dont les bits disent où sont les murs de la case :
 *   1 = haut, 2 = droite, 4 = bas, 8 = gauche.
 * Le front renvoie path = [[x, y], ...] : la suite des cases parcourues, de start à end,
 * chaque case voisine de la précédente (haut, bas, gauche ou droite) sans traverser de mur.
 */
export const MAZE_WIDTH = 8;
export const MAZE_HEIGHT = 8;
export const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING = 1000; // borne la mémoire (défi 300 Mo)
const MAX_PATH_LENGTH = 500;

export const WALL = { top: 1, right: 2, bottom: 4, left: 8 };
const MOVES = [
  [0, -1, WALL.top, WALL.bottom],
  [1, 0, WALL.right, WALL.left],
  [0, 1, WALL.bottom, WALL.top],
  [-1, 0, WALL.left, WALL.right],
];

// shortcut: captchas en mémoire comme les sessions, perdus au redémarrage et non partagés entre instances.
const pending = new Map(); // id -> { type, grid | answers, expires }

/** Labyrinthe parfait (un seul chemin entre deux cases) par parcours en profondeur aléatoire. */
export function generateMaze(width = MAZE_WIDTH, height = MAZE_HEIGHT) {
  const grid = Array.from({ length: height }, () => Array(width).fill(15));
  const seen = Array.from({ length: height }, () => Array(width).fill(false));
  const stack = [[0, 0]];
  seen[0][0] = true;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = MOVES.filter(([dx, dy]) => seen[y + dy]?.[x + dx] === false);
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [dx, dy, wall, opposite] = options[crypto.randomInt(options.length)];
    grid[y][x] &= ~wall;
    grid[y + dy][x + dx] &= ~opposite;
    seen[y + dy][x + dx] = true;
    stack.push([x + dx, y + dy]);
  }
  return grid;
}

/** true si path va de la case de départ (0,0) à la case d'arrivée (coin opposé) sans traverser de mur. */
export function isValidPath(grid, path) {
  const height = grid.length;
  const width = grid[0].length;
  if (!Array.isArray(path) || path.length < 2 || path.length > MAX_PATH_LENGTH) return false;
  const isCell = (c) =>
    Array.isArray(c) && c.length === 2 && c.every(Number.isInteger) && c[0] >= 0 && c[0] < width && c[1] >= 0 && c[1] < height;
  if (!path.every(isCell)) return false;
  const [first, last] = [path[0], path[path.length - 1]];
  if (first[0] !== 0 || first[1] !== 0 || last[0] !== width - 1 || last[1] !== height - 1) return false;
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i - 1];
    const move = MOVES.find(([dx, dy]) => x + dx === path[i][0] && y + dy === path[i][1]);
    if (!move || grid[y][x] & move[2]) return false; // pas une case voisine, ou mur entre les deux
  }
  return true;
}

const NUMBERS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit'];

function generateQuestion() {
  const a = 1 + crypto.randomInt(9);
  const b = 1 + crypto.randomInt(9);
  const sum = a + b;
  return { question: `Combien font ${NUMBERS[a]} plus ${NUMBERS[b]} ? Répondez en chiffres ou en lettres.`, answers: [String(sum), NUMBERS[sum]] };
}

function store(entry) {
  const now = Date.now();
  for (const [id, c] of pending) if (c.expires < now) pending.delete(id);
  // Map garde l'ordre d'insertion : on retire les plus anciens si trop de captchas sont en attente.
  while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
  const id = crypto.randomUUID();
  pending.set(id, { ...entry, expires: now + CAPTCHA_TTL_MS });
  return id;
}

/** Vérifie body.captcha = { id, path } ou { id, answer }. Le captcha est consommé même en cas d'échec. */
export function verifyCaptcha(captcha) {
  if (process.env.CAPTCHA_DISABLED === '1') return; // uniquement pour les tests automatiques
  const entry = typeof captcha?.id === 'string' && pending.get(captcha.id);
  if (!entry) fail(400, 'Captcha manquant, invalide ou déjà utilisé : demandez-en un nouveau');
  pending.delete(captcha.id);
  if (entry.expires < Date.now()) fail(400, 'Captcha expiré : demandez-en un nouveau');
  const ok =
    entry.type === 'maze'
      ? isValidPath(entry.grid, captcha.path)
      : typeof captcha.answer === 'string' && entry.answers.includes(captcha.answer.trim().toLowerCase());
  if (!ok) fail(400, 'Captcha incorrect : demandez-en un nouveau');
}

export const captchaRoutes = {
  // ?type=question pour l'alternative accessible (lecteur d'écran, clavier seul...).
  async 'GET /api/captcha'({ url }) {
    const type = url.searchParams.get('type') ?? 'maze';
    if (type === 'question') {
      const { question, answers } = generateQuestion();
      return { body: { id: store({ type, answers }), type, question, expires_in: CAPTCHA_TTL_MS / 1000 } };
    }
    if (type !== 'maze') fail(400, "type doit valoir 'maze' ou 'question'");
    const grid = generateMaze();
    return {
      body: {
        id: store({ type, grid }),
        type,
        width: MAZE_WIDTH,
        height: MAZE_HEIGHT,
        grid,
        walls: WALL,
        start: [0, 0],
        end: [MAZE_WIDTH - 1, MAZE_HEIGHT - 1],
        expires_in: CAPTCHA_TTL_MS / 1000,
      },
    };
  },
};
