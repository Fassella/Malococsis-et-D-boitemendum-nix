/* Captcha labyrinthe : amener la planche jusqu'à la vague.
   - Flèches du clavier (dès que le curseur n'est pas dans un champ texte).
   - Tactile / souris : glisser la planche, ou toucher une case voisine.
   - Version texte (question simple) pour qui ne peut pas utiliser le labyrinthe.
   Usage : const c = Captcha.mount(el); c.token vaut null tant que ce n'est pas réussi.
   Événement 'captcha-solved' émis sur el, detail.token. */
(function () {
  'use strict';
  const KEYS = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W' };
  const NAMES = { N: 'haut', E: 'droite', S: 'bas', W: 'gauche' };
  const NAVY = '#152751', GOLD = '#EAC531', BLUE = '#1F47AC';

  function mount(root) {
    const state = { token: null };
    let detach = () => {};
    root.classList.add('captcha');

    async function load(mode) {
      detach();
      state.token = null;
      root.innerHTML = '<p class="hint">Chargement…</p>';
      let c;
      try { c = await API.get('/api/captcha' + (mode === 'alt' ? '?mode=alt' : '')); } catch (e) {
        root.innerHTML = `<p class="error-msg">${App.esc(e.message)}</p><button type="button" class="link-btn">Réessayer</button>`;
        root.querySelector('button').onclick = () => load(mode);
        return;
      }
      if (c.mode === 'alt') renderAlt(c); else renderMaze(c);
    }

    function solved(token) {
      detach();
      state.token = token;
      root.innerHTML = '<p class="captcha-ok" role="status">Vérification réussie.</p>';
      root.dispatchEvent(new CustomEvent('captcha-solved', { detail: { token } }));
    }
    async function verify(payload, retryMode) {
      try { solved((await API.post('/api/captcha/verify', payload)).token); } catch (e) {
        await load(retryMode);
        const err = root.querySelector('.error-msg'); if (err) err.textContent = e.message;
      }
    }

    /* ---------- Version texte ---------- */
    function renderAlt(c) {
      root.innerHTML = `
        <div class="field" style="margin:0">
          <label for="captcha-answer">${App.esc(c.question)}</label>
          <div class="row"><input type="text" id="captcha-answer" inputmode="numeric" autocomplete="off" style="max-width:8rem">
          <button type="button" class="btn btn-sm" id="captcha-check">Valider</button></div>
        </div>
        <p class="error-msg" role="alert"></p>
        <button type="button" class="link-btn" id="captcha-switch">Revenir au labyrinthe</button>`;
      const input = root.querySelector('#captcha-answer');
      const check = () => verify({ id: c.id, answer: input.value }, 'alt');
      root.querySelector('#captcha-check').onclick = check;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
      root.querySelector('#captcha-switch').onclick = () => load('maze');
    }

    /* ---------- Labyrinthe ---------- */
    function renderMaze(c) {
      const maze = Maze.generate(c.seed, c.w, c.h);
      root.innerHTML = `
        <p class="captcha-title">Amenez la planche jusqu'à la vague avec les <kbd>←</kbd><kbd>↑</kbd><kbd>→</kbd><kbd>↓</kbd></p>
        <canvas tabindex="0" aria-label="Labyrinthe : utilisez les flèches du clavier pour déplacer la planche jusqu'à la vague." aria-describedby="captcha-live"></canvas>
        <p class="sr-only" id="captcha-live" aria-live="polite"></p>
        <p class="error-msg" role="alert"></p>
        <button type="button" class="link-btn" id="captcha-alt">Je ne peux pas utiliser le labyrinthe</button>`;
      const canvas = root.querySelector('canvas');
      const live = root.querySelector('#captcha-live');
      const ctx = canvas.getContext('2d');
      let pos = maze.start.slice(), moves = '', size = 48, done = false;

      function resize() {
        size = Math.max(36, Math.min(56, Math.floor((root.clientWidth - 2) / maze.w)));
        const dpr = window.devicePixelRatio || 1;
        canvas.style.width = size * maze.w + 'px';
        canvas.style.height = size * maze.h + 'px';
        canvas.width = size * maze.w * dpr; canvas.height = size * maze.h * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw();
      }

      function drawWave(cx, cy, s) {
        ctx.save(); ctx.translate(cx, cy); ctx.scale(s / 40, s / 40);
        ctx.fillStyle = BLUE;
        ctx.beginPath();
        ctx.moveTo(-16, 12); ctx.bezierCurveTo(-14, -6, 0, -16, 12, -10);
        ctx.bezierCurveTo(4, -9, -1, -2, 4, 4); ctx.bezierCurveTo(8, 8, 14, 6, 16, 2);
        ctx.lineTo(16, 12); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      function drawBoard(cx, cy, s) {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.6);
        ctx.fillStyle = GOLD; ctx.strokeStyle = NAVY; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.36, s * 0.13, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-s * 0.3, 0); ctx.lineTo(s * 0.3, 0); ctx.stroke();
        ctx.restore();
      }
      function draw() {
        const W = size * maze.w, H = size * maze.h;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = NAVY; ctx.lineWidth = 4; ctx.lineCap = 'square';
        ctx.beginPath();
        for (let y = 0; y < maze.h; y++) for (let x = 0; x < maze.w; x++) {
          const v = maze.cells[y * maze.w + x], X = x * size, Y = y * size;
          if (v & 1) { ctx.moveTo(X, Y); ctx.lineTo(X + size, Y); }
          if (v & 2) { ctx.moveTo(X + size, Y); ctx.lineTo(X + size, Y + size); }
          if (v & 4) { ctx.moveTo(X, Y + size); ctx.lineTo(X + size, Y + size); }
          if (v & 8) { ctx.moveTo(X, Y); ctx.lineTo(X, Y + size); }
        }
        ctx.stroke();
        drawWave((maze.goal[0] + 0.5) * size, (maze.goal[1] + 0.5) * size, size);
        drawBoard((pos[0] + 0.5) * size, (pos[1] + 0.5) * size, size);
      }

      function describe() {
        const open = Object.keys(NAMES).filter((d) => Maze.canMove(maze, pos[0], pos[1], d)).map((d) => NAMES[d]);
        live.textContent = `Passages : ${open.join(', ')}. Vague : ${maze.goal[0] - pos[0]} à droite, ${maze.goal[1] - pos[1]} en bas.`;
      }

      function move(d) {
        if (done || !Maze.canMove(maze, pos[0], pos[1], d)) return;
        pos[0] += Maze.DIRS[d][0]; pos[1] += Maze.DIRS[d][1];
        moves += d; draw();
        if (pos[0] === maze.goal[0] && pos[1] === maze.goal[1]) {
          done = true; live.textContent = 'La planche a atteint la vague.';
          verify({ id: c.id, moves }, 'maze');
        } else describe();
      }

      // Flèches : partout sur la page, sauf pendant la saisie dans un champ.
      const onKey = (e) => {
        if (!KEYS[e.key] || !root.isConnected) return;
        const t = document.activeElement;
        if (t && t !== canvas && (t.matches('input:not([type=checkbox]):not([type=radio]), textarea, select') || t.isContentEditable)) return;
        e.preventDefault();
        move(KEYS[e.key]);
      };
      document.addEventListener('keydown', onKey);
      window.addEventListener('resize', resize);
      detach = () => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', resize); };

      canvas.addEventListener('focus', describe);
      root.querySelector('#captcha-alt').onclick = () => load('alt');

      // Tactile / souris : glisser, ou toucher une case voisine.
      let dragging = false;
      const cellAt = (e) => { const r = canvas.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / size), Math.floor((e.clientY - r.top) / size)]; };
      const stepTo = (e) => {
        const [x, y] = cellAt(e), dx = x - pos[0], dy = y - pos[1];
        if (Math.abs(dx) + Math.abs(dy) === 1) move(dx === 1 ? 'E' : dx === -1 ? 'W' : dy === 1 ? 'S' : 'N');
      };
      canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); stepTo(e); });
      canvas.addEventListener('pointermove', (e) => { if (dragging) stepTo(e); });
      ['pointerup', 'pointercancel'].forEach((t) => canvas.addEventListener(t, () => { dragging = false; }));

      resize();
    }

    load('maze');
    return state;
  }

  window.Captcha = { mount };
})();
