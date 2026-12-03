/* Connexion (POST /api/auth/login) et inscription avec captcha (POST /api/auth/register). */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const next = new URLSearchParams(location.search).get('next');
  const safeNext =
    next && /^[\w-]+\.html$/.test(next) && next !== 'login.html' && next !== 'register.html'
      ? next
      : null;

  const go = (u) => {
    App.rememberUser(u);
    location.replace(safeNext || (u.role === 'admin' ? 'admin.html' : 'sessions.html'));
  };

  let submitting = false;
  const alertBox = $('alert');
  const focusFirstError = (form) => {
    const bad = form.querySelector('[aria-invalid=true]');
    if (bad) bad.focus();
  };

  const login = $('login-form');
  if (login) {
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submitting) return;
      App.showAlert(alertBox, '', '');
      let ok = App.fieldError(
        $('pseudo'),
        $('pseudo').value.trim() ? '' : 'Indiquez votre pseudonyme.',
      );
      ok =
        App.fieldError($('password'), $('password').value ? '' : 'Indiquez votre mot de passe.') &&
        ok;
      if (!ok) return focusFirstError(login);
      const btn = login.querySelector('[type=submit]');
      submitting = true;
      btn.disabled = true;
      try {
        const user = await API.post('/api/auth/login', {
          username: $('pseudo').value.trim(),
          password: $('password').value,
        });
        go(user);
      } catch (err) {
        submitting = false;
        App.showAlert(alertBox, 'bad', err.message);
        btn.disabled = false;
      }
    });
  }

  const reg = $('register-form');
  if (reg) {
    const captcha = Captcha.mount($('captcha'));
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submitting) return;
      App.showAlert(alertBox, '', '');
      const username = $('pseudo').value.trim();
      let ok = App.fieldError(
        $('pseudo'),
        /^[\w.-]{3,30}$/.test(username)
          ? ''
          : '3 à 30 caractères : lettres, chiffres, point, tiret ou souligné.',
      );
      ok =
        App.fieldError(
          $('password'),
          $('password').value.length >= 8
            ? ''
            : 'Le mot de passe doit faire au moins 8 caractères.',
        ) && ok;
      ok =
        App.fieldError(
          $('password2'),
          $('password2').value === $('password').value
            ? ''
            : 'Les deux mots de passe ne correspondent pas.',
        ) && ok;
      ok =
        App.fieldError(
          $('terms'),
          $('terms').checked ? '' : 'Merci de confirmer avoir lu la politique de confidentialité.',
        ) && ok;
      if (!ok) return focusFirstError(reg);
      const proof = captcha.value();
      if (!proof) {
        App.showAlert(
          alertBox,
          'bad',
          'Terminez la vérification anti-robot (labyrinthe ou question) avant de continuer.',
        );
        return captcha.focus();
      }
      const btn = reg.querySelector('[type=submit]');
      submitting = true;
      btn.disabled = true;
      try {
        App.rememberUser(
          await API.post('/api/auth/register', {
            username,
            password: $('password').value,
            captcha: proof,
          }),
        );
        location.replace('session-new.html?welcome=1');
      } catch (err) {
        submitting = false;
        btn.disabled = false;
        App.showAlert(alertBox, 'bad', err.message);
        captcha.reset(); // le captcha est consommé à chaque tentative, réussie ou non
        if (err.status === 409) $('pseudo').focus();
      }
    });
  }

  App.ready.then((user) => {
    if (user && !submitting) return go(user);
    if (login && API.isMock()) $('demo-accounts').classList.remove('hidden');
  });
})();
