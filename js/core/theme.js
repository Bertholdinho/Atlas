(function () {
  window.Atlas = window.Atlas || {};
  const { getAll, putItem, getSetting, setSetting } = window.Atlas.db;

  const ACCENTS = [
    { id: 'cyan', label: 'iOS Blue', color: '#007aff' },
    { id: 'emerald', label: 'Green', color: '#34c759' },
    { id: 'violet', label: 'Purple', color: '#af52de' },
    { id: 'amber', label: 'Orange', color: '#ff9f0a' },
    { id: 'rose', label: 'Pink', color: '#ff375f' }
  ];

  async function initTheme() {
    const theme = await getSetting('theme', 'light');
    const accent = await getSetting('accent', 'cyan');
    const material = await getSetting('visual_material', 'ios');
    applyTheme(theme, accent);
    applyMaterial(material);
  }

  function applyTheme(theme, accent) {
    const resolvedTheme = theme === 'system'
      ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : theme;
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    try { localStorage.setItem('atlas_theme', theme); localStorage.setItem('atlas_accent', accent); } catch (_) {}
    if (window.matchMedia && !window.__atlasThemeListener) {
      window.__atlasThemeListener = true;
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (document.documentElement.getAttribute('data-theme-preference') === 'system') {
          applyTheme('system', document.documentElement.getAttribute('data-accent') || 'cyan');
        }
      });
    }
    document.documentElement.setAttribute('data-theme-preference', theme);
    document.documentElement.setAttribute('data-accent', accent);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', resolvedTheme === 'dark' ? '#000000' : '#f2f2f7');
    }
  }

  function applyMaterial(material) {
    const resolvedMaterial = material === 'liquid' ? 'liquid' : 'ios';
    document.documentElement.setAttribute('data-material', resolvedMaterial);
  }

  async function openThemeModal(onDashboardWidgetsChanged, showToast) {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    const currentAccent = document.documentElement.getAttribute('data-accent') || 'cyan';
    const savedWidgets = await getSetting('dashboard_widgets', {});
    const widgets = {
      bodyEvolution: savedWidgets.bodyEvolution !== false,
      kpis: savedWidgets.kpis !== false,
      quickStart: savedWidgets.quickStart !== false,
      weeklyChart: savedWidgets.weeklyChart !== false,
      recentPRs: savedWidgets.recentPRs !== false,
      nutritionToday: savedWidgets.nutritionToday !== false,
      hydrationToday: savedWidgets.hydrationToday !== false
    };

    const backdrop = document.getElementById('modal-backdrop');
    const modal = document.getElementById('modal-content');

    modal.innerHTML = `
      <div class="card-header">
        <div>
          <h2 class="card-title">Aparência & Dados</h2>
          <p class="card-subtitle">Liquid Glass, Widgets & Backup</p>
        </div>
        <button type="button" id="close-theme-modal" class="icon-btn glass-btn" aria-label="Fechar">✕</button>
      </div>

      <div class="form-group">
        <span class="form-label">Modo Visual</span>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button type="button" class="btn ${currentTheme === 'dark' ? 'btn-primary' : 'btn-secondary'}" data-set-theme="dark">Escuro (Onyx)</button>
          <button type="button" class="btn ${currentTheme === 'light' ? 'btn-primary' : 'btn-secondary'}" data-set-theme="light">Claro (Frost)</button>
        </div>
      </div>

      <div class="form-group">
        <span class="form-label">Cor de Destaque</span>
        <div class="accent-swatches">
          ${ACCENTS.map((a) => `
            <button
              type="button"
              class="swatch-btn ${currentAccent === a.id ? 'active' : ''}"
              data-set-accent="${a.id}"
              title="${a.label}"
              style="background:${a.color}"
            ></button>
          `).join('')}
        </div>
      </div>

      <div class="form-group" style="margin-top:14px;">
        <span class="form-label">Widgets do Painel Inicial</span>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Evolução Física (Peso & Medidas)</span>
          <input type="checkbox" data-widget="bodyEvolution" ${widgets.bodyEvolution ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Nutrição de Hoje</span>
          <input type="checkbox" data-widget="nutritionToday" ${widgets.nutritionToday ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Hidratação de Hoje</span>
          <input type="checkbox" data-widget="hydrationToday" ${widgets.hydrationToday ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Resumo de KPIs Semanais (Treinos)</span>
          <input type="checkbox" data-widget="kpis" ${widgets.kpis ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Início Rápido de Fichas</span>
          <input type="checkbox" data-widget="quickStart" ${widgets.quickStart ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Gráfico de Volume (7 dias)</span>
          <input type="checkbox" data-widget="weeklyChart" ${widgets.weeklyChart ? 'checked' : ''} />
        </label>
        <label style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; cursor:pointer;">
          <span>Recordes Pessoais (PRs)</span>
          <input type="checkbox" data-widget="recentPRs" ${widgets.recentPRs ? 'checked' : ''} />
        </label>
      </div>

      <div class="form-group" style="margin-top:14px; border-top:1px solid var(--border-glass); padding-top:12px;">
        <span class="form-label">Backup Local Completo (JSON)</span>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button type="button" id="btn-export-backup" class="btn btn-secondary btn-sm">Exportar Dados</button>
          <label class="btn btn-secondary btn-sm" style="text-align:center;">
            Importar Dados
            <input type="file" id="inp-import-backup" accept=".json" style="display:none;" />
          </label>
        </div>
      </div>
    `;

    backdrop.classList.remove('hidden');

    modal.querySelector('#close-theme-modal').onclick = () => backdrop.classList.add('hidden');
    backdrop.onclick = (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    };

    modal.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.onclick = async () => {
        const nextTheme = btn.dataset.setTheme;
        const acc = document.documentElement.getAttribute('data-accent') || 'cyan';
        applyTheme(nextTheme, acc);
        await setSetting('theme', nextTheme);
        openThemeModal(onDashboardWidgetsChanged, showToast);
      };
    });

    modal.querySelectorAll('[data-set-accent]').forEach((btn) => {
      btn.onclick = async () => {
        const nextAcc = btn.dataset.setAccent;
        const th = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(th, nextAcc);
        await setSetting('accent', nextAcc);
        openThemeModal(onDashboardWidgetsChanged, showToast);
      };
    });

    modal.querySelectorAll('[data-widget]').forEach((chk) => {
      chk.onchange = async () => {
        widgets[chk.dataset.widget] = chk.checked;
        await setSetting('dashboard_widgets', widgets);
        if (onDashboardWidgetsChanged) onDashboardWidgetsChanged();
      };
    });

    modal.querySelector('#btn-export-backup').onclick = async () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        exercises: await getAll('exercises'),
        routines: await getAll('routines'),
        sessions: await getAll('sessions'),
        meal_plans: await getAll('meal_plans'),
        meal_logs: await getAll('meal_logs'),
        hydration_logs: await getAll('hydration_logs'),
        hydration_goal_ml: await getSetting('hydration_goal_ml', 2500)
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'atlas-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      URL.revokeObjectURL(url);
      if (showToast) showToast('Backup exportado!');
    };

    modal.querySelector('#inp-import-backup').onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (Array.isArray(data.exercises)) {
          for (const ex of data.exercises) await putItem('exercises', ex);
        }
        if (Array.isArray(data.routines)) {
          for (const rt of data.routines) await putItem('routines', rt);
        }
        if (Array.isArray(data.sessions)) {
          for (const ses of data.sessions) await putItem('sessions', ses);
        }
        if (Array.isArray(data.meal_plans)) {
          for (const mp of data.meal_plans) await putItem('meal_plans', mp);
        }
        if (Array.isArray(data.meal_logs)) {
          for (const ml of data.meal_logs) await putItem('meal_logs', ml);
        }
        if (Array.isArray(data.hydration_logs)) {
          for (const hl of data.hydration_logs) await putItem('hydration_logs', hl);
        }
        if (typeof data.hydration_goal_ml === 'number' && data.hydration_goal_ml > 0) {
          await setSetting('hydration_goal_ml', data.hydration_goal_ml);
        }
        backdrop.classList.add('hidden');
        if (showToast) showToast('Backup restaurado com sucesso!');
        if (onDashboardWidgetsChanged) onDashboardWidgetsChanged();
      } catch (_) {
        if (showToast) showToast('Arquivo JSON inválido');
      }
    };
  }

  window.Atlas.theme = { ACCENTS, initTheme, applyTheme, applyMaterial, openThemeModal };
})();
