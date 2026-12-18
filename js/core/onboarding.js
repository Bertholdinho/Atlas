(function () {
  window.Atlas = window.Atlas || {};
  const {
    getSetting,
    setSetting,
    putItem,
    getLocalDateKey,
    getLocalTimeStr
  } = window.Atlas.db;
  const { applyTheme } = window.Atlas.theme;

  const GOALS = [
    ['strength', 'Força', 'Aumentar cargas e acompanhar evolução'],
    ['hypertrophy', 'Hipertrofia', 'Ganhar massa muscular com consistência'],
    ['weight-loss', 'Emagrecimento', 'Criar rotina e acompanhar composição corporal'],
    ['wellbeing', 'Saúde e bem-estar', 'Mover o corpo e cuidar da rotina']
  ];

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    }[char]));
  }

  function normalizeEmail(value) {
    return String(value || '').trim().toLowerCase();
  }

  async function hashPassword(value) {
    const text = String(value || '');
    if (window.crypto?.subtle) {
      const bytes = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    return window.btoa(unescape(encodeURIComponent(text)));
  }

  function showError(container, message) {
    const error = container.querySelector('#access-error, #onboarding-error');
    if (!error) return;
    error.textContent = message || '';
    error.classList.toggle('hidden', !message);
  }

  function setAuthMode(container, mode) {
    const login = mode === 'login';
    container.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.authMode === mode);
    });
    container.querySelector('#access-name-field')?.classList.toggle('hidden', login);
    const title = container.querySelector('#access-title');
    const subtitle = container.querySelector('#access-subtitle');
    const submit = container.querySelector('#access-submit');
    if (title) title.textContent = login ? 'Entrar no Atlas' : 'Criar acesso local';
    if (subtitle) subtitle.textContent = login
      ? 'Use o acesso salvo neste dispositivo para continuar.'
      : 'Crie um perfil local para guardar suas metas e registros.';
    if (submit) submit.textContent = login ? 'Entrar' : 'Criar e continuar';
    container.dataset.authMode = mode;
    showError(container, '');
  }

  async function finishAuth(container, profile, onReady) {
    await setSetting('user_profile', profile);
    await setSetting('auth_session', true);
    await setSetting('onboarding_completed', false);
    renderOnboarding(container, onReady);
  }

  function renderAuth(container, onReady) {
    document.body.classList.add('auth-mode');
    container.innerHTML = `
      <section class="access-shell" aria-labelledby="access-title">
        <div class="access-brand">
          <span class="brand-dot"></span>
          <span>ATLAS</span>
        </div>
        <div class="access-intro">
          <span class="eyebrow">TREINO • NUTRIÇÃO • EVOLUÇÃO</span>
          <h1>Seu progresso começa com dados reais.</h1>
          <p>Um espaço privado e offline para organizar sua rotina sem exemplos prontos e sem distrações.</p>
        </div>
        <div class="access-card glass-surface">
          <div class="access-tabs" role="tablist" aria-label="Acesso">
            <button type="button" class="access-tab active" data-auth-mode="login" role="tab">Entrar</button>
            <button type="button" class="access-tab" data-auth-mode="signup" role="tab">Criar conta</button>
          </div>
          <form id="access-form" novalidate>
            <h2 id="access-title">Entrar no Atlas</h2>
            <p id="access-subtitle" class="access-copy">Use o acesso salvo neste dispositivo para continuar.</p>
            <div id="access-error" class="access-error hidden" role="alert"></div>
            <label id="access-name-field" class="form-group hidden">Nome
              <input class="input" id="access-name" autocomplete="name" placeholder="Como você quer ser chamado?" />
            </label>
            <label class="form-group">E-mail
              <input class="input" id="access-email" type="email" autocomplete="email" placeholder="voce@email.com" required />
            </label>
            <label class="form-group">Senha
              <input class="input" id="access-password" type="password" autocomplete="current-password" placeholder="Pelo menos 6 caracteres" required />
            </label>
            <label id="access-confirm-field" class="form-group hidden">Confirmar senha
              <input class="input" id="access-confirm" type="password" autocomplete="new-password" placeholder="Repita sua senha" />
            </label>
            <button class="btn btn-primary btn-block" id="access-submit" type="submit">Entrar</button>
            <button class="btn btn-secondary btn-block" id="access-guest" type="button">Continuar sem conta</button>
          </form>
          <p class="access-footnote">O acesso é local. Seus dados permanecem neste dispositivo e podem ser exportados em Configurações.</p>
        </div>
      </section>
    `;

    const modeButtons = container.querySelectorAll('[data-auth-mode]');
    modeButtons.forEach((button) => button.onclick = () => {
      const mode = button.dataset.authMode;
      setAuthMode(container, mode);
      container.querySelector('#access-confirm-field')?.classList.toggle('hidden', mode !== 'signup');
      container.querySelector('#access-password')?.setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
    });

    container.querySelector('#access-form').onsubmit = async (event) => {
      event.preventDefault();
      const mode = container.dataset.authMode || 'login';
      const email = normalizeEmail(container.querySelector('#access-email').value);
      const password = container.querySelector('#access-password').value;
      if (!email || !email.includes('@')) return showError(container, 'Informe um e-mail válido.');
      if (password.length < 6) return showError(container, 'A senha precisa ter pelo menos 6 caracteres.');

      const passwordHash = await hashPassword(password);
      if (mode === 'login') {
        const profile = await getSetting('user_profile', null);
        if (!profile || profile.kind !== 'account' || profile.email !== email || profile.passwordHash !== passwordHash) {
          return showError(container, 'E-mail ou senha não conferem neste dispositivo.');
        }
        await setSetting('auth_session', true);
        if (await getSetting('onboarding_completed', false)) onReady();
        else renderOnboarding(container, onReady);
        return;
      }

      const name = container.querySelector('#access-name').value.trim();
      const confirm = container.querySelector('#access-confirm').value;
      if (name.length < 2) return showError(container, 'Informe seu nome para criar o perfil.');
      if (password !== confirm) return showError(container, 'As senhas precisam ser iguais.');
      const existing = await getSetting('user_profile', null);
      if (existing?.email === email) return showError(container, 'Já existe um perfil com este e-mail neste dispositivo.');
      await finishAuth(container, { kind: 'account', displayName: name, email, passwordHash, createdAt: new Date().toISOString() }, onReady);
    };

    container.querySelector('#access-guest').onclick = async () => {
      const existing = await getSetting('user_profile', null);
      if (existing && existing.kind === 'account') {
        return showError(container, 'Já existe uma conta neste aparelho. Entre com e-mail e senha para não perder o acesso a ela.');
      }
      await finishAuth(container, { kind: 'guest', displayName: 'Visitante', email: '', createdAt: new Date().toISOString() }, onReady);
    };

    setAuthMode(container, 'login');
    container.querySelector('#access-confirm-field').classList.add('hidden');
  }

  function renderOnboarding(container, onReady) {
    document.body.classList.add('auth-mode');
    container.innerHTML = `
      <section class="onboarding-shell" aria-labelledby="onboarding-title">
        <div class="onboarding-progress"><span class="eyebrow">ATLAS / CONFIGURAÇÃO INICIAL</span><span>1 de 1</span></div>
        <div class="onboarding-heading">
          <h1 id="onboarding-title">Configure o Atlas para sua rotina.</h1>
          <p>Escolha suas metas e preferências. Você poderá alterar tudo depois em Configurações.</p>
        </div>
        <form id="onboarding-form" class="onboarding-form" novalidate>
          <section class="onboarding-card glass-surface">
            <div class="onboarding-card-heading"><span class="onboarding-number">01</span><div><h2>Meta principal</h2><p>O painel usará essa escolha para organizar seus próximos passos.</p></div></div>
            <div class="goal-grid">
              ${GOALS.map(([id, label, detail], index) => `<label class="goal-option"><input type="radio" name="goal" value="${id}" ${index === 0 ? 'checked' : ''}><span><strong>${label}</strong><small>${detail}</small></span></label>`).join('')}
            </div>
            <div class="onboarding-grid two-col">
              <label class="form-group">Treinos por semana<select class="select" id="goal-workouts"><option value="2">2 dias</option><option value="3" selected>3 dias</option><option value="4">4 dias</option><option value="5">5 dias</option><option value="6">6 dias</option><option value="7">Todos os dias</option></select></label>
              <label class="form-group">Duração padrão<select class="select" id="goal-duration"><option value="30">30 minutos</option><option value="45" selected>45 minutos</option><option value="60">60 minutos</option><option value="90">90 minutos</option></select></label>
            </div>
          </section>

          <section class="onboarding-card glass-surface">
            <div class="onboarding-card-heading"><span class="onboarding-number">02</span><div><h2>Dados iniciais</h2><p>Esses dados alimentam evolução física e relatórios. Os campos são opcionais.</p></div></div>
            <div class="onboarding-grid two-col">
              <label class="form-group">Peso atual (kg)<input class="input" id="initial-weight" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder="Ex.: 78,5"></label>
              <label class="form-group">Altura (cm)<input class="input" id="initial-height" type="number" inputmode="decimal" min="100" max="240" step="1" placeholder="Ex.: 175"></label>
            </div>
            <label class="form-group">Unidade de peso<select class="select" id="pref-units"><option value="kg" selected>Quilogramas (kg)</option><option value="lb">Libras (lb)</option></select></label>
          </section>

          <section class="onboarding-card glass-surface">
            <div class="onboarding-card-heading"><span class="onboarding-number">03</span><div><h2>Preferências do dia a dia</h2><p>O Atlas usará essas escolhas nos cartões e lembretes.</p></div></div>
            <div class="onboarding-grid two-col">
              <label class="form-group">Meta diária de água<select class="select" id="goal-hydration"><option value="2000">2.000 ml</option><option value="2500" selected>2.500 ml</option><option value="3000">3.000 ml</option><option value="3500">3.500 ml</option></select></label>
              <label class="form-group">Horário preferido<select class="select" id="pref-workout-time"><option value="06:30">06:30</option><option value="08:00">08:00</option><option value="12:30">12:30</option><option value="18:00" selected>18:00</option><option value="20:00">20:00</option></select></label>
            </div>
            <div class="onboarding-grid two-col">
              <label class="form-group">Tema<select class="select" id="pref-theme"><option value="light" selected>Claro</option><option value="dark">Escuro</option><option value="system">Usar tema do sistema</option></select></label>
              <label class="form-group">Lembretes<input type="checkbox" id="pref-reminders" checked><span class="checkbox-note">Receber lembretes de treino e hidratação</span></label>
            </div>
          </section>

          <div id="onboarding-error" class="access-error hidden" role="alert"></div>
          <button class="btn btn-primary btn-block onboarding-submit" type="submit">Salvar preferências e entrar no Atlas</button>
        </form>
      </section>
    `;

    container.querySelector('#onboarding-form').onsubmit = async (event) => {
      event.preventDefault();
      const profile = await getSetting('user_profile', { kind: 'guest', displayName: 'Visitante' });
      const weight = Number(container.querySelector('#initial-weight').value.replace(',', '.'));
      const height = Number(container.querySelector('#initial-height').value);
      const hydrationGoal = Number(container.querySelector('#goal-hydration').value);
      if (container.querySelector('#initial-weight').value && (!Number.isFinite(weight) || weight < 20 || weight > 400)) {
        return showError(container, 'Informe um peso entre 20 e 400 kg.');
      }
      if (container.querySelector('#initial-height').value && (!Number.isFinite(height) || height < 100 || height > 240)) {
        return showError(container, 'Informe uma altura entre 100 e 240 cm.');
      }

      const nextProfile = { ...profile, displayName: profile.displayName || 'Visitante' };
      const goal = container.querySelector('input[name="goal"]:checked')?.value || 'strength';
      await setSetting('user_profile', nextProfile);
      await setSetting('user_goals', {
        primary: goal,
        weeklyWorkouts: Number(container.querySelector('#goal-workouts').value),
        sessionDurationMin: Number(container.querySelector('#goal-duration').value),
        hydrationGoalMl: hydrationGoal
      });
      await setSetting('user_preferences', {
        units: container.querySelector('#pref-units').value,
        workoutTime: container.querySelector('#pref-workout-time').value,
        reminders: container.querySelector('#pref-reminders').checked
      });
      await setSetting('hydration_goal_ml', hydrationGoal);
      await setSetting('theme', container.querySelector('#pref-theme').value);
      await setSetting('accent', 'cyan');
      applyTheme(container.querySelector('#pref-theme').value, 'cyan');

      if (Number.isFinite(height) && height > 0) await setSetting('body_height_cm', height);
      if (Number.isFinite(weight) && weight > 0) {
        await putItem('body_weights', {
          id: 'body-initial',
          weightKg: weight,
          date: getLocalDateKey(),
          time: getLocalTimeStr(),
          note: 'Peso inicial informado na configuração do Atlas',
          createdAt: new Date().toISOString()
        });
      }
      await setSetting('onboarding_completed', true);
      document.body.classList.remove('auth-mode');
      onReady();
    };
  }

  async function start(container, onReady) {
    const profile = await getSetting('user_profile', null);
    const session = await getSetting('auth_session', false);
    const complete = await getSetting('onboarding_completed', false);
    if (profile && session && complete) return true;
    if (profile && session) renderOnboarding(container, onReady);
    else renderAuth(container, onReady);
    return false;
  }

  window.Atlas.access = { start, renderAuth, renderOnboarding, hashPassword };
})();
