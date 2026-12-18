(function () {
  window.Atlas = window.Atlas || {};
  const { getAll, getSetting, getLocalDateKey, getLocalTimeStr, formatDateBR } = window.Atlas.db;
  const { computeAnalyticsData } = window.Atlas.analytics;
  const { renderVolumeBarChartSVG } = window.Atlas.charts;
  const { computeTodayNutritionSummary, MEAL_STATUS } = window.Atlas.nutrition;
  const { computeHydrationSummaryForDate, addWaterEntry } = window.Atlas.hydration;
  const { computeBodyDashboardSummary } = window.Atlas.body;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDecimal(val, digits) {
    const d = digits === undefined ? 1 : digits;
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('pt-BR', {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  async function renderDashboardView(container, { router, startSession, showToast }) {
    const [routines, analytics, savedWidgets, nutToday, hydToday, bodySummary, profile] = await Promise.all([
      getAll('routines'),
      computeAnalyticsData(),
      getSetting('dashboard_widgets', {}),
      computeTodayNutritionSummary(),
      computeHydrationSummaryForDate(getLocalDateKey()),
      computeBodyDashboardSummary(),
      getSetting('user_profile', { displayName: 'Visitante' })
    ]);
    const [goalWeightKg, allWeights] = await Promise.all([
      getSetting('goal_weight_kg', 70), getAll('body_weights')
    ]);
    const weightsAsc = [...allWeights].filter((w) => w.date <= getLocalDateKey())
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const last7 = weightsAsc.slice(-7);
    const avg7 = last7.length ? last7.reduce((a, w) => a + Number(w.weightKg), 0) / last7.length : null;
    const startWeight = weightsAsc.length ? Number(weightsAsc[0].weightKg) : null;
    const goalPct = (avg7 !== null && startWeight !== null && goalWeightKg > startWeight)
      ? Math.max(0, Math.min(100, ((avg7 - startWeight) / (goalWeightKg - startWeight)) * 100)) : 0;

    const widgets = {
      bodyEvolution: savedWidgets.bodyEvolution !== false,
      kpis: savedWidgets.kpis !== false,
      quickStart: savedWidgets.quickStart !== false,
      weeklyChart: savedWidgets.weeklyChart !== false,
      recentPRs: savedWidgets.recentPRs !== false,
      nutritionToday: savedWidgets.nutritionToday !== false,
      hydrationToday: savedWidgets.hydrationToday !== false
    };

    const hydBarPct = Math.min(100, hydToday.percentage);
    const todayWeekday = new Date().getDay();
    const sortedRoutines = [...routines].sort((a, b) => {
      const aToday = Array.isArray(a.weekdays) && a.weekdays.includes(todayWeekday) ? 0 : 1;
      const bToday = Array.isArray(b.weekdays) && b.weekdays.includes(todayWeekday) ? 0 : 1;
      return aToday - bToday;
    });
    const todayRoutine = sortedRoutines.find((r) => Array.isArray(r.weekdays) && r.weekdays.includes(todayWeekday)) || null;
    const hasWeekdayRoutines = routines.some((r) => Array.isArray(r.weekdays) && r.weekdays.length);
    const topProgression = analytics.loadProgressions && analytics.loadProgressions.length > 0
      ? analytics.loadProgressions[0]
      : null;

    container.innerHTML = `
      <div class="glass-surface card dashboard-welcome-card">
        <span class="badge">Painel pessoal</span>
        <h2 class="card-title" style="font-size:1.25rem; margin-top:8px;">Olá, ${escapeHtml(profile?.displayName || 'Visitante')}</h2>
        <p class="card-subtitle" style="margin-top:4px;">Seus registros aparecem aqui conforme você usa o Atlas.</p>
        ${!routines.length && !analytics.totalSessions ? '<p class="dashboard-empty-note">Comece criando sua primeira ficha de treino ou registrando uma medida corporal.</p>' : ''}
      </div>

      ${widgets.bodyEvolution ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Evolução Física</h3>
              <p class="card-subtitle">Peso corporal e últimas medidas registradas</p>
            </div>
            <button type="button" id="dash-go-body" class="chip-btn accent">Abrir</button>
          </div>

          <div class="kpi-grid-2" style="margin-bottom:10px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">
                ${bodySummary.latestWeight ? `${formatDecimal(bodySummary.latestWeight.weightKg, 2)} kg` : '—'}
              </span>
              <span class="kpi-label">
                ${bodySummary.latestWeight
                  ? `Peso Atual (${formatDateBR(bodySummary.latestWeight.date, false)})`
                  : 'Peso Atual (sem reg.)'}
              </span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value" style="font-size:1.05rem;">
                ${bodySummary.weightDeltaPrev !== null
                  ? `${bodySummary.weightDeltaPrev > 0 ? '+' : ''}${formatDecimal(bodySummary.weightDeltaPrev, 2)} kg`
                  : (bodySummary.latestWeight ? '1º registro' : '—')}
              </span>
              <span class="kpi-label">Variação Recente</span>
            </div>
          </div>

          ${bodySummary.latestMeasurements.length > 0 ? `
            <div style="display:flex; flex-direction:column; gap:6px;">
              <span class="form-label" style="font-size:0.7rem;">Últimas Medidas Registradas</span>
              ${bodySummary.latestMeasurements.map((m) => `
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.78rem; padding:6px 10px; border-radius:10px; background:var(--bg-input);">
                  <span><strong>${escapeHtml(m.typeName)}</strong> <span style="color:var(--text-secondary);">(${formatDateBR(m.date, false)})</span></span>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <strong>${formatDecimal(m.value, 1)} ${escapeHtml(m.unit)}</strong>
                    ${m.deltaPrev !== null && m.deltaPrev !== 0
                      ? `<span class="badge" style="font-size:0.65rem; padding:2px 6px;">${m.deltaPrev > 0 ? '+' : ''}${formatDecimal(m.deltaPrev, 1)}</span>`
                      : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <div style="padding:8px 10px; border-radius:10px; background:var(--bg-input); display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span style="font-size:0.76rem; color:var(--text-secondary);">Nenhuma medida corporal registrada ainda.</span>
              <button type="button" id="dash-reg-body" class="btn btn-secondary btn-xs">Registrar</button>
            </div>
          `}
        </div>
      ` : ''}

      ${widgets.bodyEvolution && avg7 !== null ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Meta: ${formatDecimal(goalWeightKg, 0)} kg</h3>
              <p class="card-subtitle">Média das últimas ${last7.length} pesagens — oscila menos que um dia isolado</p>
            </div>
            <span class="badge">${formatDecimal(avg7, 2)} kg</span>
          </div>
          <div class="goal-track"><div class="goal-fill" style="width:${goalPct.toFixed(1)}%"></div></div>
          <div class="goal-meta">
            <span>Início ${formatDecimal(startWeight, 2)} kg</span>
            <span>${avg7 >= goalWeightKg ? 'Meta alcançada 🎉' : `Faltam ${formatDecimal(goalWeightKg - avg7, 2)} kg`}</span>
            <span>${formatDecimal(goalWeightKg, 0)} kg</span>
          </div>
        </div>
      ` : ''}

      ${widgets.kpis ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Treino & Progressão</h3>
              <p class="card-subtitle">Frequência semanal e evolução de cargas</p>
            </div>
            <button type="button" id="dash-go-reports" class="chip-btn">Relatórios</button>
          </div>

          <div class="kpi-grid" style="margin-bottom:${topProgression ? '10px' : '0'};">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${analytics.weeklyWorkouts}×</span>
              <span class="kpi-label">Treinos (7d)</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${(analytics.totalVolume / 1000).toFixed(1)}t</span>
              <span class="kpi-label">Volume Geral</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${analytics.prs.length}</span>
              <span class="kpi-label">PRs Ativos</span>
            </div>
          </div>

          ${topProgression ? `
            <div style="padding:8px 10px; border-radius:10px; background:var(--bg-input); display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.78rem;">
              <span style="color:var(--text-secondary);">Progressão: <strong style="color:var(--text-primary);">${escapeHtml(topProgression.exerciseName)}</strong></span>
              <span class="badge">${topProgression.firstWeight} → ${topProgression.lastWeight} kg (${topProgression.diff > 0 ? '+' : ''}${formatDecimal(topProgression.diff, 1)})</span>
            </div>
          ` : ''}
        </div>
      ` : ''}

      ${widgets.nutritionToday ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Nutrição de Hoje</h3>
              <p class="card-subtitle">
                ${nutToday.summary.executedCount} de ${nutToday.summary.plannedCount} refeições • Consistência ${nutToday.summary.consistencyPct}%
              </p>
            </div>
            <button type="button" id="dash-go-nutrition" class="chip-btn accent">Abrir</button>
          </div>

          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-fill" style="width:${nutToday.summary.consistencyPct}%;"></div>
          </div>
          ${nutToday.totals ? `
          <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:4px;">
            <span><strong>${nutToday.totals.actual.kcal.toLocaleString('pt-BR')}</strong> / ${nutToday.targets.kcal.toLocaleString('pt-BR')} kcal</span>
            <span><strong>${nutToday.totals.actual.protein}</strong> / ${nutToday.targets.protein} g proteína</span>
          </div>
          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-fill" style="width:${Math.min(100, Math.round((nutToday.totals.actual.kcal / Math.max(1, nutToday.targets.kcal)) * 100))}%;"></div>
          </div>` : ''}

          <div style="padding:9px 12px; border-radius:12px; background:var(--bg-input); margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <span style="font-size:0.78rem; color:var(--text-secondary);">Próxima refeição:</span>
            <strong style="font-size:0.82rem; color:var(--accent);">
              ${nutToday.nextMeal
                ? `${nutToday.nextMeal.plannedTime} • ${escapeHtml(nutToday.nextMeal.name)}`
                : (nutToday.summary.plannedCount > 0 ? 'Todas concluídas / registradas' : 'Nenhuma planejada')}
            </strong>
          </div>

          ${nutToday.meals.length > 0 ? `
            <div style="display:flex; flex-direction:column; gap:6px;">
              ${nutToday.meals.slice(0, 4).map((m) => {
                const stInfo = MEAL_STATUS[m.status || 'pending'] || MEAL_STATUS.pending;
                return `
                  <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.78rem;">
                    <span><strong>${m.plannedTime || m.actualTime || '--:--'}</strong> • ${escapeHtml(m.name)}</span>
                    <span class="badge ${stInfo.badgeClass}">${stInfo.label}</span>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}

      ${widgets.hydrationToday ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Hidratação de Hoje</h3>
              <p class="card-subtitle">
                ${hydToday.consumedMl.toLocaleString('pt-BR')} / ${hydToday.goalMl.toLocaleString('pt-BR')} ml (${hydToday.percentage}%)
              </p>
            </div>
            <button type="button" id="dash-go-hydration" class="chip-btn accent">Detalhes</button>
          </div>

          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-fill" style="width:${hydBarPct}%;"></div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <span style="font-size:0.78rem; color:var(--text-secondary);">
              ${hydToday.remainingMl > 0
                ? `Faltam <strong>${hydToday.remainingMl.toLocaleString('pt-BR')} ml</strong>`
                : `<strong style="color:var(--success);">Meta diária atingida!</strong>`}
            </span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-secondary btn-xs" data-dash-water="250">+250 ml</button>
              <button type="button" class="btn btn-primary btn-xs" data-dash-water="500">+500 ml</button>
            </div>
          </div>
        </div>
      ` : ''}

      ${widgets.quickStart ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${todayRoutine ? 'Treino de hoje' : 'Início Rápido'}</h3>
              <p class="card-subtitle">${todayRoutine ? escapeHtml(todayRoutine.name) : (hasWeekdayRoutines ? 'Hoje é descanso no seu split 💤' : 'Dispare uma ficha com timer integrado')}</p>
            </div>
            <button type="button" id="dash-all-workouts" class="chip-btn">Ver todas</button>
          </div>
          <div class="list-stack">
            ${routines.length === 0 ? `
              <div class="dashboard-empty-row">
                <span>Nenhuma ficha criada ainda.</span>
                <button type="button" class="btn btn-secondary btn-xs" data-go-workouts>Montar ficha</button>
              </div>
            ` : sortedRoutines.slice(0, 3).map((rt) => `
              <div class="glass-surface item-row">
                <div>
                  <div style="font-weight:700; font-size:0.88rem;">${escapeHtml(rt.name)}${todayRoutine && rt.id === todayRoutine.id ? ' <span class="badge badge-success">Hoje</span>' : ''}</div>
                  <div style="font-size:0.74rem; color:var(--text-secondary);">${rt.exercises.length} exercícios • ${escapeHtml(rt.tag || 'Treino')}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-quick-start="${rt.id}">Iniciar</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${widgets.weeklyChart ? `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Volume de Treino (7 dias)</h3>
              <p class="card-subtitle">Resumo visual da semana</p>
            </div>
            <button type="button" id="dash-go-analytics" class="chip-btn">Detalhes</button>
          </div>
          ${renderVolumeBarChartSVG(analytics.dailySeries)}
        </div>
      ` : ''}

      ${widgets.recentPRs && analytics.prs.length ? `
        <div class="glass-surface card">
          <div class="card-header">
            <h3 class="card-title">Destaques de Carga (PRs)</h3>
          </div>
          <div class="list-stack">
            ${analytics.prs.slice(0, 3).map((pr) => `
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem;">
                <span>${escapeHtml(pr.exerciseName)}</span>
                <span class="badge">${pr.maxWeight} kg × ${pr.reps}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    const btnBody = container.querySelector('#dash-go-body');
    if (btnBody) btnBody.onclick = () => router.navigate('body');

    const btnRegBody = container.querySelector('#dash-reg-body');
    if (btnRegBody) btnRegBody.onclick = () => router.navigate('body');

    const btnReports = container.querySelector('#dash-go-reports');
    if (btnReports) btnReports.onclick = () => router.navigate('analytics');

    const btnNut = container.querySelector('#dash-go-nutrition');
    if (btnNut) btnNut.onclick = () => router.navigate('nutrition');

    const btnHyd = container.querySelector('#dash-go-hydration');
    if (btnHyd) btnHyd.onclick = () => router.navigate('hydration');

    container.querySelectorAll('[data-dash-water]').forEach((btn) => {
      btn.onclick = async () => {
        const ml = Number(btn.dataset.dashWater);
        await addWaterEntry({
          dateKey: getLocalDateKey(),
          amountMl: ml,
          time: getLocalTimeStr(),
          note: `Atalho Painel (${ml} ml)`
        });
        if (showToast) showToast(`+${ml} ml adicionados!`);
        renderDashboardView(container, { router, startSession, showToast });
      };
    });

    const btnAll = container.querySelector('#dash-all-workouts');
    if (btnAll) btnAll.onclick = () => router.navigate('workouts');
    const btnGoWorkouts = container.querySelector('[data-go-workouts]');
    if (btnGoWorkouts) btnGoWorkouts.onclick = () => router.navigate('workouts');

    const btnAnalytics = container.querySelector('#dash-go-analytics');
    if (btnAnalytics) btnAnalytics.onclick = () => router.navigate('analytics');

    container.querySelectorAll('[data-quick-start]').forEach((btn) => {
      btn.onclick = async () => {
        await startSession(btn.dataset.quickStart);
        router.navigate('session');
      };
    });
  }

  window.Atlas.dashboard = { renderDashboardView };
})();
