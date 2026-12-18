(function () {
  const { ensureSeeded } = window.Atlas.seed;
  const { start: startAccess } = window.Atlas.access;
  const { initTheme, openThemeModal } = window.Atlas.theme;
  const { Router } = window.Atlas;
  const { renderDashboardView } = window.Atlas.dashboard;
  const { renderWorkoutsView } = window.Atlas.workouts;
  const { renderExercisesView } = window.Atlas.exercises;
  const { renderHistoryView } = window.Atlas.history;
  const { renderAnalyticsView } = window.Atlas.analytics;
  const { renderNutritionView } = window.Atlas.nutrition;
  const { renderHydrationView } = window.Atlas.hydration;
  const { renderBodyView } = window.Atlas.body;
  const { SessionController } = window.Atlas.session;
  const { renderSettingsView } = window.Atlas.settings;
  const { syncNotifications } = window.Atlas.notifications;
  const { getSetting, setSetting } = window.Atlas.db;
  const IOS_VISUAL_VERSION = 2;

  function showToast(message, action) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.innerHTML = '';
    const label = document.createElement('span');
    label.textContent = message;
    toast.appendChild(label);
    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'toast-action'; btn.textContent = action.label;
      btn.onclick = () => { toast.classList.add('hidden'); action.onClick(); };
      toast.appendChild(btn);
    }
    toast.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.add('hidden'), action ? 6000 : 2800);
  }
  window.Atlas.showToast = showToast;

  // Modal global: Esc / toque fora fecham, trava o fundo, foco inicial.
  function wireModal() {
    const backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop._wired) return;
    backdrop._wired = true;
    const close = () => backdrop.classList.add('hidden');
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) close();
    });
    new MutationObserver(() => {
      const open = !backdrop.classList.contains('hidden');
      document.body.classList.toggle('modal-open', open);
      if (open) {
        const first = backdrop.querySelector('input, select, textarea, button:not([data-close-modal])');
        if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (_) {} }, 60);
      }
    }).observe(backdrop, { attributes: true, attributeFilter: ['class'] });
  }

  async function bootstrap() {
    try {
      await ensureSeeded();
      const visualVersion = await getSetting('visual_refresh_version', 0);
      if (Number(visualVersion) < IOS_VISUAL_VERSION) {
        await setSetting('theme', 'light');
        await setSetting('accent', 'cyan');
        await setSetting('visual_refresh_version', IOS_VISUAL_VERSION);
      }
      await initTheme();
    } catch (err) {
      console.warn('Atlas init warning:', err);
    }

    const sessionPill = document.getElementById('btn-active-session-pill');
    const navContext = document.getElementById('nav-context');
    const navContextTitle = document.getElementById('nav-context-title');
    const navContextDetail = document.getElementById('nav-context-detail');
    const navContextTime = document.getElementById('nav-context-time');

    const updateNavContext = (isActive, context) => {
      if (!navContext) return;
      navContext.classList.toggle('hidden', !isActive);
      if (!isActive || !context) return;
      if (navContextTitle) navContextTitle.textContent = context.title;
      if (navContextDetail) navContextDetail.textContent = context.detail;
      if (navContextTime) navContextTime.textContent = context.time;
    };

    const sessionController = new SessionController({
      showToast,
      onSessionStateChange: (isActive, context) => {
        if (sessionPill) sessionPill.classList.toggle('hidden', !isActive);
        updateNavContext(isActive, context || sessionController.getContext());
      }
    });

    const startSession = async (routineId) => {
      return sessionController.start(routineId);
    };

    const router = new Router({
      dashboard: (el) => renderDashboardView(el, { router, startSession, showToast }),
      workouts: (el) => renderWorkoutsView(el, { router, startSession, showToast }),
      nutrition: (el) => renderNutritionView(el, { showToast }),
      hydration: (el) => renderHydrationView(el, { showToast }),
      body: (el) => renderBodyView(el, { showToast }),
      exercises: (el) => renderExercisesView(el, { showToast }),
      history: (el) => renderHistoryView(el, { showToast }),
      analytics: (el) => renderAnalyticsView(el),
      session: (el) => sessionController.render(el, { router }),
      settings: (el) => renderSettingsView(el, { router })
    });

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.onclick = () => router.navigate(btn.dataset.route);
    });

    if (sessionPill) {
      sessionPill.onclick = () => router.navigate('session');
    }
    if (navContext) {
      navContext.onclick = () => router.navigate('session');
    }

    document.querySelectorAll('[data-rest-delta]').forEach((btn) => {
      btn.onclick = () => sessionController.adjustRest(Number(btn.dataset.restDelta));
    });

    const skipRestBtn = document.getElementById('btn-skip-rest');
    if (skipRestBtn) {
      skipRestBtn.onclick = () => sessionController.stopRest(false);
    }

    const themeBtn = document.getElementById('btn-theme-modal');
    if (themeBtn) {
      themeBtn.onclick = () => router.navigate('settings');
    }

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js?v=7').catch(() => {});
    }

    try {
      const notificationPrefs = await window.Atlas.db.getSetting('notification_prefs', null);
      if (notificationPrefs) await syncNotifications(notificationPrefs);
    } catch (error) {
      console.info('Atlas notifications unavailable:', error.message);
    }

    wireModal();
    // Pede armazenamento persistente: reduz risco de o Android despejar o banco.
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) {}

    const restored = sessionController.restoreDraft();
    if (restored) showToast('Treino em andamento restaurado', {
      label: 'Continuar', onClick: () => router.navigate('session')
    });

    const initialRoute = ['workouts', 'nutrition', 'hydration', 'body'].includes(location.hash.slice(1))
      ? location.hash.slice(1) : 'dashboard';
    const mainView = document.getElementById('main-view');
    const enterApp = async () => {
      document.body.classList.remove('auth-mode');
      await router.navigate(initialRoute);
    };

    const isReady = await startAccess(mainView, enterApp);
    if (isReady) {
      document.body.classList.remove('auth-mode');
      await router.navigate(initialRoute);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
