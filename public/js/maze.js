/* Générateur de labyrinthe déterministe (graine -> labyrinthe).
   Partagé front / back : utilisable dans le navigateur (window.Maze)
   et dans Node (require('./public/js/maze.js')) pour que Back 2 vérifie
   le chemin envoyé par le client avec exactement le même labyrinthe. */
(function (root) {
  'use strict';

  // PRNG mulberry32 : même graine => même suite de nombres partout.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Bits de murs : N=1, E=2, S=4, W=8 (1 = mur présent)
  const DIRS = { N: [0, -1, 1, 4], E: [1, 0, 2, 8], S: [0, 1, 4, 1], W: [-1, 0, 8, 2] };

  function generate(seed, w, h) {
    const rand = rng(seed);
    const cells = new Array(w * h).fill(15);
    const seen = new Array(w * h).fill(false);
    const stack = [[0, 0]];
    seen[0] = true;
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const options = Object.keys(DIRS).filter((d) => {
        const nx = x + DIRS[d][0],
          ny = y + DIRS[d][1];
        return nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny * w + nx];
      });
      if (!options.length) {
        stack.pop();
        continue;
      }
      const d = options[Math.floor(rand() * options.length)];
      const [dx, dy, wall, opp] = DIRS[d];
      const nx = x + dx,
        ny = y + dy;
      cells[y * w + x] &= ~wall;
      cells[ny * w + nx] &= ~opp;
      seen[ny * w + nx] = true;
      stack.push([nx, ny]);
    }
    return { w, h, cells, start: [0, 0], goal: [w - 1, h - 1] };
  }

  function canMove(maze, x, y, d) {
    return (maze.cells[y * maze.w + x] & DIRS[d][2]) === 0;
  }

  // Rejoue une suite de déplacements "NESW..." ; true si on atteint la vague.
  function verifyPath(maze, moves) {
    let [x, y] = maze.start;
    for (const d of moves) {
      if (!DIRS[d] || !canMove(maze, x, y, d)) return false;
      x += DIRS[d][0];
      y += DIRS[d][1];
    }
    return x === maze.goal[0] && y === maze.goal[1];
  }

  const api = { generate, canMove, verifyPath, DIRS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Maze = api;
})(typeof window !== 'undefined' ? window : globalThis);
