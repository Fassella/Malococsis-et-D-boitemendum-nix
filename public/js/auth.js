/* Connexion et inscription */
App.ready.then((user) => {
  const next = new URLSearchParams(location.search).get('next');
  const go = (u) => { location.href = next && /^[\w-]+\.html$/.test(next) ? next : (u.role === 'admin' ? 'admin.html' : 'sessions.html'); };
  if (user) return go(user);
  const alertBox = document.getElementById('alert');
  const $ = (id) => document.getElementById(id);

  const login = $('login-form');
  if (login) login.addEventListener('submit', async (e) => {
    e.preventDefault();
    let ok = App.fieldError($('pseudo'), $('pseudo').value.trim() ? '' : 'Indiquez votre pseudonyme.');
    ok = App.fieldError($('password'), $('password').value ? '' : 'Indiquez votre mot de passe.') && ok;
    if (!ok) return;
    const btn = login.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      go((await API.post('/api/login', { pseudo: $('pseudo').value.trim(), password: $('password').value })).user);
    } catch (err) { App.showAlert(alertBox, 'bad', err.message); btn.disabled = false; }
  });

  const reg = $('register-form');
  if (reg) {
    const captcha = Captcha.mount($('captcha'));
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pseudo = $('pseudo').value.trim();
      let ok = App.fieldError($('pseudo'), /^[\w.-]{3,20}$/.test(pseudo) ? '' : '3 à 20 caractères : lettres, chiffres, point, tiret ou souligné.');
      ok = App.fieldError($('password'), $('password').value.length >= 8 ? '' : 'Le mot de passe doit faire au moins 8 caractères.') && ok;
      ok = App.fieldError($('password2'), $('password2').value === $('password').value ? '' : 'Les deux mots de passe ne correspondent pas.') && ok;
      $('terms-error').textContent = $('terms').checked ? '' : 'Merci de confirmer avoir lu la politique de confidentialité.';
      ok = $('terms').checked && ok;
      if (!captcha.token) { App.showAlert(alertBox, 'warn', 'Terminez la vérification (labyrinthe ou question) avant de valider.'); ok = false; }
      else App.showAlert(alertBox, '', '');
      if (!ok) { const bad = reg.querySelector('[aria-invalid=true]'); if (bad) bad.focus(); return; }
      const btn = reg.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await API.post('/api/register', { pseudo, password: $('password').value, captchaToken: captcha.token });
        location.href = 'session-new.html?welcome=1';
      } catch (err) {
        App.showAlert(alertBox, 'bad', err.message); btn.disabled = false;
        if (/captcha/i.test(err.message)) location.reload();
      }
    });
  }
});
