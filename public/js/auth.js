/* Connexion (POST /api/auth/login) et inscription avec captcha (POST /api/auth/register). */
App.ready.then((user) => {
  const $ = (id) => document.getElementById(id);
  const next = new URLSearchParams(location.search).get('next');
  const go = (u) => {
    App.rememberUser(u);
    location.href =
      next && /^[\w-]+\.html$/.test(next)
        ? next
        : u.role === 'admin'
          ? 'admin.html'
          : 'sessions.html';
  };
  if (user) return go(user);
  const alertBox = $('alert');
  const focusFirstError = (form) => {
    const bad = form.querySelector('[aria-invalid=true]');
    if (bad) bad.focus();
  };

  const login = $('login-form');
  if (login) {
    if (API.isMock()) $('demo-accounts').classList.remove('hidden');
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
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
      btn.disabled = true;
      try {
        go(
          await API.post('/api/auth/login', {
            username: $('pseudo').value.trim(),
            password: $('password').value,
          }),
        );
      } catch (err) {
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
      btn.disabled = true;
      try {
        App.rememberUser(
          await API.post('/api/auth/register', {
            username,
            password: $('password').value,
            captcha: proof,
          }),
        );
        location.href = 'session-new.html?welcome=1';
      } catch (err) {
        btn.disabled = false;
        App.showAlert(alertBox, 'bad', err.message);
        captcha.reset(); // le captcha est consommé à chaque tentative, réussie ou non
        if (err.status === 409) $('pseudo').focus();
      }
    });
  }
});
