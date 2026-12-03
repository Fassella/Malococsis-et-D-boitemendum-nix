/* Captcha : glisser la planche jusqu'à la vague (curseur).
   - Souris / tactile : glisser le curseur.
   - Clavier : flèches gauche / droite sur le curseur (c'est un <input type="range">).
   - Version texte (question simple) pour qui ne peut pas l'utiliser.
   Le serveur place la vague (target, 0 à 100) et vérifie la position et une durée minimale.
   Usage : const c = Captcha.mount(el); c.token vaut null tant que ce n'est pas réussi.
   Événement 'captcha-solved' émis sur el, detail.token. */
(function () {
  'use strict';

  function mount(root) {
    const state = { token: null };
    root.classList.add('captcha');

    async function load(mode) {
      state.token = null;
      root.innerHTML = '<p class="hint">Chargement…</p>';
      let c;
      try { c = await API.get('/api/captcha' + (mode === 'alt' ? '?mode=alt' : '')); } catch (e) {
        root.innerHTML = `<p class="error-msg">${App.esc(e.message)}</p><button type="button" class="link-btn">Réessayer</button>`;
        root.querySelector('button').onclick = () => load(mode);
        return;
      }
      if (c.mode === 'alt') renderAlt(c); else renderSlider(c);
    }

    function solved(token) {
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

    /* ---------- Curseur ---------- */
    function renderSlider(c) {
      root.innerHTML = `
        <p class="captcha-title" id="cap-label">Glissez la planche jusque sous la vague</p>
        <div class="slide-track">
          <svg class="slide-wave" style="left:${c.target}%" viewBox="0 0 40 30" aria-hidden="true"><path d="M2 28C4 10 18 0 30 6 22 7 18 14 22 20c3 4 9 3 14-2l2 10z" fill="#1F47AC"/></svg>
          <input type="range" min="0" max="100" value="0" step="1" aria-labelledby="cap-label" aria-describedby="cap-help">
        </div>
        <p class="hint" id="cap-help">Au clavier : flèches gauche / droite, puis Entrée.<span class="sr-only"> La vague est à ${c.target} %.</span></p>
        <p class="error-msg" role="alert"></p>
        <button type="button" class="link-btn" id="captcha-alt">Je ne peux pas utiliser le curseur</button>`;
      const input = root.querySelector('input');
      const send = () => verify({ id: c.id, value: Number(input.value) }, 'slider');
      // Souris / tactile : on vérifie au relâchement. Clavier : les flèches bougent, Entrée valide
      // (l'événement « change » part à chaque flèche, on ne s'en sert donc pas).
      input.addEventListener('pointerup', send);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      root.querySelector('#captcha-alt').onclick = () => load('alt');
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
        <button type="button" class="link-btn" id="captcha-switch">Revenir au curseur</button>`;
      const input = root.querySelector('#captcha-answer');
      const check = () => verify({ id: c.id, answer: input.value }, 'alt');
      root.querySelector('#captcha-check').onclick = check;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
      root.querySelector('#captcha-switch').onclick = () => load('slider');
    }

    load('slider');
    return state;
  }

  window.Captcha = { mount };
})();
