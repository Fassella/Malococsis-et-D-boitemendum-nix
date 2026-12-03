/* Captcha de l'inscription (GET /api/captcha, voir Backend/ROUTES.md).
   - Labyrinthe en canvas : flèches du clavier, boutons à l'écran, ou clic/tap sur une case voisine.
   - Alternative accessible : une addition écrite en lettres (?type=question).
   Le captcha est à usage unique : après un refus du serveur, appeler reset() pour en charger un neuf.
   Usage : const c = Captcha.mount(element); c.value() -> { id, path } | { id, answer } | null */
(function () {
  'use strict';

  const MOVES = { N: [0, -1, 1], E: [1, 0, 2], S: [0, 1, 4], W: [-1, 0, 8] };
  const KEYS = {
    ArrowUp: 'N',
    ArrowRight: 'E',
    ArrowDown: 'S',
    ArrowLeft: 'W',
    Up: 'N',
    Right: 'E',
    Down: 'S',
    Left: 'W',
  };
  const CODES = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W' };
  const dirFromEvent = (e) => KEYS[e.key] || CODES[e.code] || null;
  const NAMES = { N: 'haut', E: 'droite', S: 'bas', W: 'gauche' };
  const SIZE = 240;

  function mount(root) {
    let data = null; // réponse de GET /api/captcha
    let path = []; // cases parcourues [[x, y], ...]
    let type = 'maze';
    let loading = false;

    root.classList.add('captcha');
    root.innerHTML = `
      <fieldset>
        <legend>Vérification anti-robot</legend>
        <div data-part="maze">
          <p class="hint" id="captcha-help">Guidez la vague du coin en haut à gauche jusqu'à la lune en bas à droite :
            flèches du clavier, boutons, ou clic sur une case voisine.</p>
          <div class="captcha-board">
            <canvas width="${SIZE * 2}" height="${SIZE * 2}" tabindex="0" role="img" aria-describedby="captcha-help"></canvas>
            <div class="captcha-pad">
              ${Object.keys(NAMES)
                .map(
                  (d) =>
                    `<button type="button" class="key key-sm" data-d="${d}" aria-label="Aller vers le ${NAMES[d]}">${{ N: '▲', E: '▶', S: '▼', W: '◀' }[d]}</button>`,
                )
                .join('')}
            </div>
          </div>
          <p class="captcha-status" aria-live="polite"></p>
          <div class="row">
            <button type="button" class="btn btn-sm btn-soft" data-act="restart">Recommencer</button>
            <button type="button" class="link-btn" data-act="question">Je préfère répondre à une question</button>
          </div>
        </div>
        <div data-part="question" class="hidden">
          <div class="field">
            <label for="captcha-answer" data-part="label">Chargement…</label>
            <input type="text" id="captcha-answer" autocomplete="off" inputmode="text">
          </div>
          <button type="button" class="link-btn" data-act="maze">Revenir au labyrinthe</button>
        </div>
      </fieldset>`;

    const $ = (sel) => root.querySelector(sel);
    const canvas = $('canvas');
    const ctx = canvas.getContext('2d');
    const status = $('.captcha-status');
    const answer = $('#captcha-answer');

    const solved = () =>
      data &&
      data.type === 'maze' &&
      path.length > 1 &&
      path[path.length - 1][0] === data.end[0] &&
      path[path.length - 1][1] === data.end[1];

    function draw() {
      if (!data || data.type !== 'maze') return;
      const c = (SIZE * 2) / data.width;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Trace du chemin
      ctx.strokeStyle = 'rgba(31, 71, 172, .35)';
      ctx.lineWidth = c * 0.3;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo']((x + 0.5) * c, (y + 0.5) * c));
      ctx.stroke();
      // Arrivée (lune) et joueur (vague)
      const [ex, ey] = data.end;
      ctx.fillStyle = '#EAC531';
      ctx.beginPath();
      ctx.arc((ex + 0.5) * c, (ey + 0.5) * c, c * 0.3, 0, Math.PI * 2);
      ctx.fill();
      const [px, py] = path[path.length - 1];
      ctx.fillStyle = '#1F47AC';
      ctx.beginPath();
      ctx.arc((px + 0.5) * c, (py + 0.5) * c, c * 0.28, 0, Math.PI * 2);
      ctx.fill();
      // Murs : bits 1 haut, 2 droite, 4 bas, 8 gauche
      ctx.strokeStyle = '#152751';
      ctx.lineWidth = 4;
      ctx.lineCap = 'square';
      ctx.beginPath();
      data.grid.forEach((row, y) =>
        row.forEach((w, x) => {
          const line = (x1, y1, x2, y2) => {
            ctx.moveTo(x1 * c, y1 * c);
            ctx.lineTo(x2 * c, y2 * c);
          };
          if (w & 1) line(x, y, x + 1, y);
          if (w & 2) line(x + 1, y, x + 1, y + 1);
          if (w & 4) line(x, y + 1, x + 1, y + 1);
          if (w & 8) line(x, y, x, y + 1);
        }),
      );
      ctx.stroke();
      canvas.setAttribute(
        'aria-label',
        solved()
          ? 'Labyrinthe résolu.'
          : `Labyrinthe de ${data.width} cases sur ${data.height}. Vous êtes ligne ${py + 1}, colonne ${px + 1}. La sortie est ligne ${ey + 1}, colonne ${ex + 1}.`,
      );
    }

    function move(dir) {
      if (!data || data.type !== 'maze' || solved()) return;
      const [x, y] = path[path.length - 1];
      const [dx, dy, wall] = MOVES[dir];
      if (data.grid[y][x] & wall) {
        load('Mur touché ! Retour au départ avec un nouveau labyrinthe.');
        return;
      }
      const prev = path[path.length - 2];
      if (prev && prev[0] === x + dx && prev[1] === y + dy)
        path.pop(); // retour en arrière : on efface la trace
      else if (path.length < 499) path.push([x + dx, y + dy]);
      status.textContent = solved() ? '✓ Labyrinthe résolu, vous pouvez créer votre compte.' : '';
      status.classList.toggle('ok', solved());
      draw();
    }

    async function load(notice) {
      if (loading) return;
      loading = true;
      data = null;
      path = [];
      answer.value = '';
      status.textContent = 'Chargement…';
      status.classList.remove('ok');
      try {
        data = await API.get('/api/captcha' + (type === 'question' ? '?type=question' : ''));
        if (data.type === 'question') {
          $('[data-part="label"]').textContent = data.question;
        } else {
          path = [data.start.slice()];
          status.textContent = typeof notice === 'string' ? notice : '';
          draw();
        }
      } catch (e) {
        status.textContent = 'Impossible de charger la vérification : ' + e.message;
        $('[data-part="label"]').textContent = status.textContent;
      } finally {
        loading = false;
      }
    }

    function setType(t) {
      type = t;
      $('[data-part="maze"]').classList.toggle('hidden', t !== 'maze');
      $('[data-part="question"]').classList.toggle('hidden', t !== 'question');
      load().then(() => (t === 'question' ? answer : canvas).focus());
    }

    function onKeyDown(e) {
      if (!root.isConnected || type !== 'maze' || !data || data.type !== 'maze' || solved()) return;
      const t = e.target;
      if (
        t &&
        t.matches &&
        t.matches(
          'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable="true"]',
        )
      ) {
        return;
      }
      const dir = dirFromEvent(e);
      if (dir) {
        e.preventDefault();
        move(dir);
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    canvas.addEventListener('pointerdown', (e) => {
      canvas.focus({ preventScroll: true });
      if (!data || data.type !== 'maze') return;
      const r = canvas.getBoundingClientRect();
      const cx = Math.floor((e.clientX - r.left) / (r.width / data.width));
      const cy = Math.floor((e.clientY - r.top) / (r.height / data.height));
      const [x, y] = path[path.length - 1];
      const dir = Object.keys(MOVES).find((d) => x + MOVES[d][0] === cx && y + MOVES[d][1] === cy);
      if (dir) move(dir);
    });
    root.querySelectorAll('[data-d]').forEach((b) =>
      b.addEventListener('click', () => {
        move(b.dataset.d);
        canvas.focus({ preventScroll: true });
      }),
    );
    $('[data-act="restart"]').addEventListener('click', () => {
      if (data) {
        path = [data.start.slice()];
        status.textContent = '';
        status.classList.remove('ok');
        draw();
      }
      canvas.focus({ preventScroll: true });
    });
    $('[data-act="question"]').addEventListener('click', () => setType('question'));
    $('[data-act="maze"]').addEventListener('click', () => setType('maze'));

    load();

    return {
      value() {
        if (!data) return null;
        if (data.type === 'question')
          return answer.value.trim() ? { id: data.id, answer: answer.value.trim() } : null;
        return solved() ? { id: data.id, path } : null;
      },
      reset: load,
      focus() {
        (type === 'question' ? answer : canvas).focus();
      },
    };
  }

  window.Captcha = { mount };
})();
