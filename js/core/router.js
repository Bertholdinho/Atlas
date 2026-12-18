(function () {
  window.Atlas = window.Atlas || {};

  const SUBTITLES = {
    dashboard: 'Visão Geral',
    workouts: 'Fichas de Treino',
    nutrition: 'Nutrição & Planejamento',
    hydration: 'Hidratação Diária',
    body: 'Evolução Física',
    exercises: 'Biblioteca de Exercícios',
    history: 'Histórico de Sessões',
    analytics: 'Relatórios Gerais',
    session: 'Treino em Execução',
    settings: 'Configurações'
  };

  class Router {
    constructor(routes) {
      this.routes = routes;
      this.current = 'dashboard';
      this._seq = 0;
      this._fromHistory = false;
      window.addEventListener('popstate', (event) => {
        const route = (event.state && event.state.atlasRoute) || 'dashboard';
        this._fromHistory = true;
        this.navigate(route).finally(() => { this._fromHistory = false; });
      });
    }

    async navigate(route, params) {
      if (!this.routes[route]) return;
      const seq = ++this._seq;
      if (route === this.current && !params && !this._fromHistory && this._entered) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      this._entered = true;
      if (!this._fromHistory) {
        try {
          const state = { atlasRoute: route };
          if (!history.state || !history.state.atlasRoute) history.replaceState(state, '', '#' + route);
          else history.pushState(state, '', '#' + route);
        } catch (_) {}
      }
      const previousRoute = this.current;
      this.current = route;

      document.querySelectorAll('.nav-item').forEach((btn) => {
        const isActive = btn.dataset.route === route;
        btn.classList.toggle('active', isActive);
        if (isActive) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
      });
      document.title = 'Atlas — ' + (SUBTITLES[route] || 'Atlas');
      window.scrollTo(0, 0);
      const activeNav = document.querySelector(`.nav-item[data-route="${route}"]`);
      const bottomNav = document.querySelector('.bottom-nav');
      if (bottomNav) bottomNav.classList.toggle('nav-without-active', !activeNav);
      if (activeNav && bottomNav) {
        const items = [...bottomNav.querySelectorAll('.nav-item')];
        bottomNav.style.setProperty('--nav-index', Math.max(0, items.indexOf(activeNav)));
      }

      const sub = document.getElementById('topbar-subtitle');
      if (sub) sub.textContent = SUBTITLES[route] || 'Atlas';

      const container = document.getElementById('main-view');
      container.classList.remove('route-enter-active');
      container.classList.remove('route-direction-forward', 'route-direction-back');
      const routeOrder = ['dashboard', 'workouts', 'nutrition', 'hydration', 'body'];
      const previousIndex = routeOrder.indexOf(previousRoute);
      const nextIndex = routeOrder.indexOf(route);
      const isBack = previousIndex >= 0 && nextIndex >= 0 && nextIndex < previousIndex;
      container.classList.add(isBack ? 'route-direction-back' : 'route-direction-forward', 'route-exit');
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (seq !== this._seq) return; // toque rápido: só a última rota renderiza
      await this.routes[route](container, params || {});
      if (seq !== this._seq) return;
      container.classList.remove('route-exit', 'route-enter-active');
      container.classList.add('route-enter');
      requestAnimationFrame(() => container.classList.add('route-enter-active'));
      clearTimeout(container._routeAnimationTimer);
      container._routeAnimationTimer = setTimeout(() => {
        container.classList.remove('route-enter', 'route-enter-active');
      }, 420);
    }
  }

  window.Atlas.Router = Router;
})();
