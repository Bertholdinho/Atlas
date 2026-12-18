(function () {
  window.Atlas = window.Atlas || {};
  const {
    getAll,
    putItem,
    deleteItem,
    getLocalDateKey,
    getLocalTimeStr,
    parseLocalDateKey,
    shiftDateKey,
    getSetting,
    setSetting
  } = window.Atlas.db;
  const { renderNutritionConsistencyChartSVG } = window.Atlas.charts;

  const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const WEEKDAYS_FULL = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const DISPLAY_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const UNITS = ['g', 'ml', 'un', 'colher', 'xícara', 'fatia', 'scoop', 'porção'];

  const MEAL_STATUS = {
    pending: { label: 'Pendente', badgeClass: 'badge-muted', weight: 0 },
    completed: { label: 'Realizada conforme planejado', badgeClass: 'badge-success', weight: 1.0 },
    partial: { label: 'Realizada parcialmente', badgeClass: 'badge-warning', weight: 0.5 },
    substituted: { label: 'Realizada com substituições', badgeClass: 'badge', weight: 0.85 },
    missed: { label: 'Não realizada', badgeClass: 'badge-danger', weight: 0 }
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }


  // ---------- kcal / proteína (v7) ----------
  // Valores aproximados (referências tipo TACO/rótulo), editáveis por alimento.
  // Hipercalórico: rótulo real do Lucas — 2 scoops = 270 kcal / 8 g proteína.
  const DEFAULT_FOOD_LIBRARY = [
    ['Arroz branco cozido', 200, 'g', 256, 5], ['Feijão carioca cozido', 150, 'g', 114, 7],
    ['Frango grelhado', 120, 'g', 192, 37], ['Carne moída cozida', 120, 'g', 264, 31],
    ['Ovo cozido', 1, 'un', 78, 6], ['Leite integral', 250, 'ml', 150, 8],
    ['Leite com café', 200, 'ml', 100, 5], ['Pão francês', 1, 'un', 150, 4],
    ['Pão de forma (fatia)', 1, 'fatia', 70, 2], ['Pasta de amendoim', 1, 'colher', 120, 5],
    ['Banana', 1, 'un', 105, 1], ['Aveia', 40, 'g', 150, 5],
    ['Hipercalórico (2 scoops)', 2, 'scoop', 270, 8], ['Azeite', 1, 'colher', 90, 0],
    ['Iogurte natural', 170, 'g', 100, 6], ['Granola', 40, 'g', 180, 4],
    ['Queijo muçarela (fatia)', 1, 'fatia', 60, 4], ['Manteiga', 1, 'colher', 72, 0],
    ['Batata-doce cozida', 200, 'g', 172, 3], ['Macarrão cozido', 200, 'g', 300, 10]
  ].map(([name, quantity, unit, kcal, protein], i) => ({
    id: 'food-lib-' + (i + 1), name, quantity, unit, kcal, protein
  }));
  const DEFAULT_TARGETS = { kcal: 2700, protein: 135 };

  async function getFoodLibrary() {
    const saved = await getSetting('food_library', null);
    return Array.isArray(saved) && saved.length ? saved : DEFAULT_FOOD_LIBRARY;
  }
  async function getNutritionTargets() {
    const saved = await getSetting('nutrition_targets', null);
    return { ...DEFAULT_TARGETS, ...(saved || {}) };
  }
  function foodFromLibrary(entry) {
    const q = Number(entry.quantity) || 1;
    return {
      id: 'f-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      name: entry.name, quantity: q, unit: entry.unit,
      kcal: Number(entry.kcal) || 0, protein: Number(entry.protein) || 0,
      kcalPerUnit: (Number(entry.kcal) || 0) / q,
      proteinPerUnit: (Number(entry.protein) || 0) / q
    };
  }
  function foodsTotals(foods) {
    return (Array.isArray(foods) ? foods : []).reduce((acc, f) => ({
      kcal: acc.kcal + (Number(f.kcal) || 0),
      protein: acc.protein + (Number(f.protein) || 0)
    }), { kcal: 0, protein: 0 });
  }
  // Consumo real: só refeições feitas contam; parcial usa o multiplicador de porção.
  function mealActualTotals(meal) {
    const st = meal.status || 'pending';
    if (!['completed', 'substituted', 'partial'].includes(st)) return { kcal: 0, protein: 0 };
    const portion = Number(meal.portion) > 0 ? Number(meal.portion) : (st === 'partial' ? 0.5 : 1);
    const t = foodsTotals(meal.foods);
    return { kcal: Math.round(t.kcal * portion), protein: Math.round(t.protein * portion) };
  }
  function dayNutritionTotals(meals) {
    const actual = meals.reduce((acc, m) => {
      const t = mealActualTotals(m);
      return { kcal: acc.kcal + t.kcal, protein: acc.protein + t.protein };
    }, { kcal: 0, protein: 0 });
    const planned = meals.filter((m) => !m.isExtra).reduce((acc, m) => {
      const t = foodsTotals(m.plannedSnapshot ? m.plannedSnapshot.foods : m.foods);
      return { kcal: acc.kcal + t.kcal, protein: acc.protein + t.protein };
    }, { kcal: 0, protein: 0 });
    return { actual, planned };
  }
  function fmtTotals(t) {
    return t && (t.kcal > 0 || t.protein > 0)
      ? `${Math.round(t.kcal).toLocaleString('pt-BR')} kcal • ${Math.round(t.protein)} g proteína` : '';
  }

  // Template de refeições da rotina do Lucas (editável depois; não sobrescreve nada).
  function mealTemplatePlans(library) {
    const pick = (name, qty) => {
      const entry = library.find((e) => e.name === name);
      if (!entry) return { id: 'f-' + Math.random().toString(36).slice(2, 8), name, quantity: qty || 1, unit: 'porção', kcal: 0, protein: 0 };
      const food = foodFromLibrary(entry);
      if (qty && qty !== food.quantity) {
        food.quantity = qty;
        food.kcal = Math.round(food.kcalPerUnit * qty);
        food.protein = Math.round(food.proteinPerUnit * qty);
      }
      return food;
    };
    const ALL = [0, 1, 2, 3, 4, 5, 6];
    const TRAINING = [1, 2, 3, 5, 6]; // seg, ter, qua, sex, sáb
    const now = new Date().toISOString();
    return [
      { templateId: 'tpl-cafe', name: 'Café leve', plannedTime: '08:00', daysOfWeek: ALL,
        notes: 'Leve pra descer de manhã. Se não der a pasta, troca por manteiga/queijo.',
        foods: [pick('Leite com café'), pick('Pão francês'), pick('Pasta de amendoim')] },
      { templateId: 'tpl-almoco', name: 'Almoço', plannedTime: '12:00', daysOfWeek: ALL,
        notes: 'Arroz + feijão + proteína. Azeite é o truque calórico sem encher.',
        foods: [pick('Arroz branco cozido'), pick('Feijão carioca cozido'), pick('Frango grelhado'), pick('Azeite')] },
      { templateId: 'tpl-pos-treino', name: 'Pós-treino (hipercalórico)', plannedTime: '16:30', daysOfWeek: TRAINING,
        notes: '2 scoops batidos com leite integral + banana.',
        foods: [pick('Hipercalórico (2 scoops)'), pick('Leite integral'), pick('Banana')] },
      { templateId: 'tpl-jantar', name: 'Jantar', plannedTime: '19:00', daysOfWeek: ALL,
        notes: 'Parecido com o almoço; varia a proteína.',
        foods: [pick('Arroz branco cozido'), pick('Feijão carioca cozido'), pick('Carne moída cozida')] },
      { templateId: 'tpl-ceia', name: 'Ceia', plannedTime: '22:30', daysOfWeek: ALL,
        notes: 'Vitamina leve antes de dormir.',
        foods: [pick('Leite integral'), pick('Aveia'), pick('Pasta de amendoim')] }
    ].map((plan) => ({
      id: 'mp-' + plan.templateId, active: true, createdAt: now, updatedAt: now, ...plan
    }));
  }
  async function applyMealTemplate() {
    const [library, existing] = await Promise.all([getFoodLibrary(), getAll('meal_plans')]);
    const existingIds = new Set(existing.map((p) => p.templateId).filter(Boolean));
    const plans = mealTemplatePlans(library).filter((p) => !existingIds.has(p.templateId));
    for (const plan of plans) await putItem('meal_plans', plan);
    return plans.length;
  }

  function formatFoodsSummary(foods) {
    if (!Array.isArray(foods) || foods.length === 0) return 'Sem alimentos detalhados';
    return foods
      .map((f) => `${escapeHtml(f.name)} (${f.quantity} ${escapeHtml(f.unit)}${Number(f.kcal) ? ` • ${Math.round(f.kcal)} kcal` : ''})`)
      .join(' • ');
  }

  // Congela dias passados em meal_logs para que edições futuras no planejamento nunca alterem registros históricos
  async function ensureHistoricalMealSnapshots() {
    const todayKey = getLocalDateKey();
    const [plans, logs] = await Promise.all([getAll('meal_plans'), getAll('meal_logs')]);
    const loggedDates = new Set(logs.map((l) => l.date));

    for (let i = 1; i <= 14; i++) {
      const pastKey = shiftDateKey(todayKey, -i);
      if (loggedDates.has(pastKey)) continue;

      const weekday = parseLocalDateKey(pastKey).getDay();
      const activePlans = plans.filter(
        (p) => p.active !== false && Array.isArray(p.daysOfWeek) && p.daysOfWeek.includes(weekday)
      );

      for (const plan of activePlans) {
        await putItem('meal_logs', {
          id: `mlog-${pastKey}-${plan.id}`,
          date: pastKey,
          planId: plan.id,
          isExtra: false,
          plannedSnapshot: {
            name: plan.name,
            plannedTime: plan.plannedTime,
            foods: JSON.parse(JSON.stringify(plan.foods || [])),
            notes: plan.notes || ''
          },
          name: plan.name,
          plannedTime: plan.plannedTime,
          actualTime: '',
          status: 'pending',
          foods: JSON.parse(JSON.stringify(plan.foods || [])),
          substitutions: [],
          notes: '',
          customized: false
        });
      }
    }
  }

  // Constrói a visão de refeições de uma data separando planejamento e consumo real
  async function getDayMeals(dateKey) {
    const todayKey = getLocalDateKey();
    const [plans, logs] = await Promise.all([getAll('meal_plans'), getAll('meal_logs')]);
    const dayLogs = logs.filter((l) => l.date === dateKey);

    if (dateKey < todayKey) {
      // Passado: exclusivamente registros históricos imutáveis
      return dayLogs.sort((a, b) => (a.plannedTime || a.actualTime || '').localeCompare(b.plannedTime || b.actualTime || ''));
    }

    const weekday = parseLocalDateKey(dateKey).getDay();
    const activePlans = plans.filter(
      (p) => p.active !== false && Array.isArray(p.daysOfWeek) && p.daysOfWeek.includes(weekday)
    );

    const byPlanId = new Map();
    const extras = [];

    for (const log of dayLogs) {
      if (log.isExtra || !log.planId) {
        extras.push(log);
      } else {
        byPlanId.set(log.planId, log);
      }
    }

    const result = [];

    // Para hoje ou futuro, combina o plano ativo com logs já realizados
    for (const plan of activePlans) {
      const existingLog = byPlanId.get(plan.id);
      if (existingLog) {
        result.push(existingLog);
        byPlanId.delete(plan.id);
      } else {
        result.push({
          id: `mlog-${dateKey}-${plan.id}`,
          date: dateKey,
          planId: plan.id,
          isExtra: false,
          plannedSnapshot: {
            name: plan.name,
            plannedTime: plan.plannedTime,
            foods: JSON.parse(JSON.stringify(plan.foods || [])),
            notes: plan.notes || ''
          },
          name: plan.name,
          plannedTime: plan.plannedTime,
          actualTime: '',
          status: 'pending',
          foods: JSON.parse(JSON.stringify(plan.foods || [])),
          substitutions: [],
          notes: '',
          customized: false
        });
      }
    }

    // Preserva qualquer refeição que já foi registrada hoje mesmo se o plano foi desativado/alterado depois
    for (const orphanLog of byPlanId.values()) {
      if (orphanLog.status !== 'pending' || orphanLog.customized) {
        result.push(orphanLog);
      }
    }

    for (const ex of extras) {
      result.push(ex);
    }

    return result.sort((a, b) => (a.plannedTime || a.actualTime || '99:99').localeCompare(b.plannedTime || b.actualTime || '99:99'));
  }

  function summarizeMealsList(meals) {
    const plannedMeals = meals.filter((m) => !m.isExtra);
    const extraMeals = meals.filter((m) => m.isExtra);
    const plannedCount = plannedMeals.length;

    let completed = 0;
    let partial = 0;
    let substituted = 0;
    let missed = 0;
    let pending = 0;
    let weightedSum = 0;

    for (const m of plannedMeals) {
      const st = m.status || 'pending';
      if (st === 'completed') {
        completed += 1;
        weightedSum += 1.0;
      } else if (st === 'substituted') {
        substituted += 1;
        weightedSum += 0.85;
      } else if (st === 'partial') {
        partial += 1;
        weightedSum += 0.5;
      } else if (st === 'missed') {
        missed += 1;
      } else {
        pending += 1;
      }
    }

    const executedCount = completed + substituted + partial;
    const consistencyPct = plannedCount > 0 ? Math.min(100, Math.round((weightedSum / plannedCount) * 100)) : 0;

    return {
      plannedCount,
      executedCount,
      completed,
      partial,
      substituted,
      missed,
      pending,
      extraCount: extraMeals.length,
      consistencyPct
    };
  }

  async function computeTodayNutritionSummary() {
    const todayKey = getLocalDateKey();
    const meals = await getDayMeals(todayKey);
    const summary = summarizeMealsList(meals);
    const nowTime = getLocalTimeStr();

    const pendingMeals = meals.filter((m) => !m.isExtra && (m.status || 'pending') === 'pending');
    const upcoming = pendingMeals.find((m) => (m.plannedTime || '00:00') >= nowTime) || pendingMeals[0] || null;

    const [targets] = await Promise.all([getNutritionTargets()]);
    return {
      dateKey: todayKey,
      meals,
      summary,
      nextMeal: upcoming,
      totals: dayNutritionTotals(meals),
      targets
    };
  }

  async function renderNutritionView(container, { showToast }) {
    let activeTab = 'daily';
    let selectedDate = getLocalDateKey();
    let selectedPlanWeekday = new Date().getDay();
    let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    let historySelectedDate = getLocalDateKey();

    async function render() {
      container.innerHTML = `
        <div class="sub-tabs" role="tablist">
          <button type="button" class="sub-tab ${activeTab === 'daily' ? 'active' : ''}" data-nut-tab="daily">Registro Diário</button>
          <button type="button" class="sub-tab ${activeTab === 'plan' ? 'active' : ''}" data-nut-tab="plan">Planejamento</button>
          <button type="button" class="sub-tab ${activeTab === 'history' ? 'active' : ''}" data-nut-tab="history">Histórico</button>
        </div>
        <div id="nutrition-tab-body" class="list-stack"></div>
      `;

      container.querySelectorAll('[data-nut-tab]').forEach((btn) => {
        btn.onclick = () => {
          activeTab = btn.dataset.nutTab;
          render();
        };
      });

      const body = container.querySelector('#nutrition-tab-body');
      if (activeTab === 'daily') {
        await renderDailyTab(body);
      } else if (activeTab === 'plan') {
        await renderPlanTab(body);
      } else {
        await renderHistoryTab(body);
      }
    }

    // -----------------------------------------------------------------
    // ABA 1: REGISTRO DA ALIMENTAÇÃO REALIZADA
    // -----------------------------------------------------------------
    async function renderDailyTab(body) {
      const todayKey = getLocalDateKey();
      const meals = await getDayMeals(selectedDate);
      const summary = summarizeMealsList(meals);
      const targets = await getNutritionTargets();
      const totals = dayNutritionTotals(meals);
      const kcalPct = targets.kcal > 0 ? Math.min(100, Math.round((totals.actual.kcal / targets.kcal) * 100)) : 0;
      const proteinPct = targets.protein > 0 ? Math.min(100, Math.round((totals.actual.protein / targets.protein) * 100)) : 0;
      const dt = parseLocalDateKey(selectedDate);
      const isToday = selectedDate === todayKey;
      const dateTitle = isToday
        ? `Hoje • ${dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}`
        : `${WEEKDAYS_FULL[dt.getDay()]} • ${dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}`;

      const nowTime = getLocalTimeStr();
      const pendingMeals = meals.filter((m) => !m.isExtra && (m.status || 'pending') === 'pending');
      const nextMeal = isToday
        ? (pendingMeals.find((m) => (m.plannedTime || '00:00') >= nowTime) || pendingMeals[0] || null)
        : null;

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:10px;">
            <button type="button" id="nut-prev-day" class="btn btn-secondary btn-sm">◀</button>
            <div style="text-align:center;">
              <h2 class="card-title">${dateTitle}</h2>
              ${!isToday ? `<button type="button" id="nut-go-today" class="chip-btn" style="margin-top:4px;">Voltar para Hoje</button>` : `<span class="card-subtitle">Registro separado do planejamento</span>`}
            </div>
            <button type="button" id="nut-next-day" class="btn btn-secondary btn-sm">▶</button>
          </div>

          <div class="kpi-grid" style="margin-bottom:12px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${summary.executedCount}/${summary.plannedCount}</span>
              <span class="kpi-label">Realizadas</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${summary.consistencyPct}%</span>
              <span class="kpi-label">Consistência</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${nextMeal ? nextMeal.plannedTime : (summary.plannedCount > 0 ? 'OK' : '—')}</span>
              <span class="kpi-label">${nextMeal ? 'Próxima' : 'Status Dia'}</span>
            </div>
          </div>

          <div class="progress-track">
            <div class="progress-fill" style="width:${summary.consistencyPct}%;"></div>
          </div>

          <div style="margin-top:14px;">
            <div style="display:flex; justify-content:space-between; align-items:baseline;">
              <strong style="font-size:1.05rem;">${totals.actual.kcal.toLocaleString('pt-BR')} <small style="color:var(--text-secondary); font-weight:600;">/ ${targets.kcal.toLocaleString('pt-BR')} kcal</small></strong>
              <span class="card-subtitle">${totals.actual.kcal >= targets.kcal ? 'Meta batida 🎉' : `Faltam ${(targets.kcal - totals.actual.kcal).toLocaleString('pt-BR')} kcal`}</span>
            </div>
            <div class="progress-track" style="margin:6px 0 10px;"><div class="progress-fill" style="width:${kcalPct}%;"></div></div>
            <div style="display:flex; justify-content:space-between; align-items:baseline;">
              <strong>${totals.actual.protein} <small style="color:var(--text-secondary); font-weight:600;">/ ${targets.protein} g proteína</small></strong>
              <span class="card-subtitle">${totals.actual.protein >= targets.protein ? 'Meta batida 🎉' : `Faltam ${targets.protein - totals.actual.protein} g`}</span>
            </div>
            <div class="progress-track" style="margin:6px 0 4px;"><div class="progress-fill" style="width:${proteinPct}%;"></div></div>
            ${totals.planned.kcal > 0 ? `<p class="card-subtitle">Plano do dia: ${fmtTotals(totals.planned)} (valores aproximados, editáveis por alimento)</p>` : ''}
          </div>
          ${nextMeal ? `
            <p class="card-subtitle" style="margin-top:8px;">
              Próxima planejada: <strong style="color:var(--text-primary);">${escapeHtml(nextMeal.name)}</strong> às <strong>${nextMeal.plannedTime}</strong>
            </p>
          ` : ''}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span class="form-label">Refeições do dia (${meals.length})</span>
          <button type="button" id="btn-add-extra-meal" class="btn btn-secondary btn-sm">+ Refeição Avulsa</button>
        </div>

        ${meals.length === 0 ? `
          <div class="glass-surface card" style="text-align:center;">
            <p class="card-subtitle" style="margin-bottom:12px;">Nenhuma refeição planejada ou registrada para este dia.</p>
            <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
              <button type="button" id="btn-apply-meal-template" class="btn btn-primary btn-sm">Usar modelo da minha rotina</button>
              <button type="button" id="btn-empty-go-plan" class="btn btn-secondary btn-sm">Configurar Planejamento</button>
            </div>
            <p class="card-subtitle" style="margin-top:10px;">Café leve 08:00 • Almoço 12:00 • Pós-treino 16:30 • Jantar 19:00 • Ceia 22:30 — tudo editável depois.</p>
          </div>
        ` : `
          <div class="list-stack">
            ${meals.map((m, idx) => {
              const stInfo = MEAL_STATUS[m.status || 'pending'] || MEAL_STATUS.pending;
              const plannedFoods = m.plannedSnapshot ? m.plannedSnapshot.foods : m.foods;
              const hasActualDiff = m.customized && (
                m.status === 'substituted' ||
                m.status === 'partial' ||
                m.isExtra ||
                JSON.stringify(m.foods) !== JSON.stringify(plannedFoods)
              );
              return `
                <div class="glass-surface card">
                  <div class="card-header" style="margin-bottom:8px;">
                    <div>
                      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
                        <span class="badge">${m.isExtra ? 'Avulsa' : (m.plannedTime || '--:--')}</span>
                        ${m.actualTime ? `<span class="badge badge-muted">Real: ${m.actualTime}</span>` : ''}
                        <span class="badge ${stInfo.badgeClass}">${stInfo.label}</span>
                        ${fmtTotals(mealActualTotals(m).kcal ? mealActualTotals(m) : foodsTotals(plannedFoods)) ? `<span class="badge badge-muted">${fmtTotals(mealActualTotals(m).kcal ? mealActualTotals(m) : foodsTotals(plannedFoods))}</span>` : ''}
                      </div>
                      <h3 class="card-title">${escapeHtml(m.name)}</h3>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-log="${idx}">Registrar</button>
                  </div>

                  ${!m.isExtra ? `
                    <div style="font-size:0.78rem; color:var(--text-secondary); padding:7px 10px; border-radius:10px; background:var(--bg-input); margin-bottom:6px;">
                      <strong style="color:var(--text-primary);">Planejado:</strong> ${formatFoodsSummary(plannedFoods)}
                    </div>
                  ` : ''}

                  ${hasActualDiff ? `
                    <div style="font-size:0.78rem; color:var(--text-primary); padding:7px 10px; border-radius:10px; background:var(--accent-soft); border:1px solid var(--border-glass); margin-bottom:6px;">
                      <strong>Consumo real:</strong> ${formatFoodsSummary(m.foods)}
                    </div>
                  ` : ''}

                  ${Array.isArray(m.substitutions) && m.substitutions.length > 0 ? `
                    <div style="font-size:0.76rem; color:var(--accent); margin-bottom:6px;">
                      <strong>Substituições:</strong> ${m.substitutions.map((s) => `${escapeHtml(s.from)} → ${escapeHtml(s.to)}`).join('; ')}
                    </div>
                  ` : ''}

                  ${m.notes ? `
                    <p class="card-subtitle" style="margin-bottom:6px;">Obs: ${escapeHtml(m.notes)}</p>
                  ` : ''}

                  ${!m.isExtra ? `
                    <div class="meal-actions-row">
                      <button type="button" class="btn btn-xs ${m.status === 'completed' ? 'btn-primary' : 'btn-secondary'}" data-quick-status="${idx}:completed">✓ Conforme plano</button>
                      <button type="button" class="btn btn-xs ${m.status === 'substituted' ? 'btn-primary' : 'btn-secondary'}" data-quick-status="${idx}:substituted">⇄ Substituída</button>
                      <button type="button" class="btn btn-xs ${m.status === 'partial' ? 'btn-primary' : 'btn-secondary'}" data-quick-status="${idx}:partial">½ Parcial</button>
                      <button type="button" class="btn btn-xs ${m.status === 'missed' ? 'btn-danger' : 'btn-secondary'}" data-quick-status="${idx}:missed">✕ Não feita</button>
                    </div>
                  ` : `
                    <div class="meal-actions-row">
                      <button type="button" class="btn btn-danger btn-xs" data-del-extra="${m.id}">Excluir avulsa</button>
                    </div>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        `}
      `;

      body.querySelector('#nut-prev-day').onclick = () => {
        selectedDate = shiftDateKey(selectedDate, -1);
        renderDailyTab(body);
      };
      body.querySelector('#nut-next-day').onclick = () => {
        selectedDate = shiftDateKey(selectedDate, 1);
        renderDailyTab(body);
      };
      const btnToday = body.querySelector('#nut-go-today');
      if (btnToday) {
        btnToday.onclick = () => {
          selectedDate = getLocalDateKey();
          renderDailyTab(body);
        };
      }
      const btnTemplate = body.querySelector('#btn-apply-meal-template');
      if (btnTemplate) {
        btnTemplate.onclick = async () => {
          const added = await applyMealTemplate();
          showToast(added ? `Modelo aplicado: ${added} refeições criadas` : 'Modelo já estava aplicado');
          renderDailyTab(body);
        };
      }
      const btnEmptyPlan = body.querySelector('#btn-empty-go-plan');
      if (btnEmptyPlan) {
        btnEmptyPlan.onclick = () => {
          activeTab = 'plan';
          render();
        };
      }

      body.querySelector('#btn-add-extra-meal').onclick = () => {
        const extraDraft = {
          id: 'mlog-extra-' + Date.now(),
          date: selectedDate,
          planId: null,
          isExtra: true,
          plannedSnapshot: null,
          name: 'Refeição Avulsa',
          plannedTime: '',
          actualTime: getLocalTimeStr(),
          status: 'completed',
          foods: [{ id: 'f-' + Date.now(), name: '', quantity: 1, unit: 'porção' }],
          substitutions: [],
          notes: '',
          customized: true
        };
        openMealLogModal(extraDraft, () => renderDailyTab(body), showToast);
      };

      body.querySelectorAll('[data-edit-log]').forEach((btn) => {
        btn.onclick = () => {
          const meal = meals[Number(btn.dataset.editLog)];
          openMealLogModal(meal, () => renderDailyTab(body), showToast);
        };
      });

      body.querySelectorAll('[data-del-extra]').forEach((btn) => {
        btn.onclick = async () => {
          await deleteItem('meal_logs', btn.dataset.delExtra);
          showToast('Refeição avulsa removida');
          renderDailyTab(body);
        };
      });

      body.querySelectorAll('[data-quick-status]').forEach((btn) => {
        btn.onclick = async () => {
          const [idxStr, nextStatus] = btn.dataset.quickStatus.split(':');
          const meal = meals[Number(idxStr)];
          if (!meal) return;

          if (nextStatus === 'substituted') {
            const copy = JSON.parse(JSON.stringify(meal));
            copy.status = 'substituted';
            if (!copy.actualTime) copy.actualTime = getLocalTimeStr();
            openMealLogModal(copy, () => renderDailyTab(body), showToast);
            return;
          }

          const updated = JSON.parse(JSON.stringify(meal));
          updated.status = nextStatus;
          updated.portion = nextStatus === 'partial' ? 0.5 : 1;
          updated.customized = true;
          if (nextStatus !== 'pending' && nextStatus !== 'missed' && !updated.actualTime) {
            updated.actualTime = getLocalTimeStr();
          }
          if (nextStatus === 'completed' && updated.plannedSnapshot) {
            updated.foods = JSON.parse(JSON.stringify(updated.plannedSnapshot.foods || []));
          }
          await putItem('meal_logs', updated);
          showToast(`Status atualizado: ${MEAL_STATUS[nextStatus].label}`);
          renderDailyTab(body);
        };
      });
    }

    // -----------------------------------------------------------------
    // MODAL DE REGISTRO DE CONSUMO REAL (SEPARADO DO PLANEJAMENTO)
    // -----------------------------------------------------------------
    async function openMealLogModal(mealRecord, onSaved, toastFn) {
      const library = await getFoodLibrary();
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');
      const draft = JSON.parse(JSON.stringify(mealRecord));
      if (!draft.actualTime && draft.status !== 'pending' && draft.status !== 'missed') {
        draft.actualTime = getLocalTimeStr();
      }
      if (!Array.isArray(draft.foods)) draft.foods = [];
      if (!Array.isArray(draft.substitutions)) draft.substitutions = [];

      function draw() {
        modal.innerHTML = `
          <div class="card-header">
            <div>
              <h2 class="card-title">Registrar Consumo Real</h2>
              <p class="card-subtitle">${escapeHtml(draft.name)} • ${draft.date}</p>
            </div>
            <button type="button" id="close-mlog-modal" class="icon-btn glass-btn">✕</button>
          </div>

          ${draft.isExtra ? `
            <div class="form-group">
              <label class="form-label">Nome da Refeição Avulsa</label>
              <input id="mlog-name" class="input" value="${escapeHtml(draft.name)}" placeholder="Ex: Lanche da tarde" />
            </div>
          ` : ''}

          <div style="display:grid; grid-template-columns:1fr 120px; gap:8px;">
            <div class="form-group">
              <label class="form-label">Estado da Refeição</label>
              <select id="mlog-status" class="select">
                ${Object.entries(MEAL_STATUS).map(([key, info]) => `
                  <option value="${key}" ${draft.status === key ? 'selected' : ''}>${info.label}</option>
                `).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Horário Real</label>
              <input id="mlog-actual-time" type="time" class="input" value="${escapeHtml(draft.actualTime || '')}" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Quanto você comeu? (multiplica kcal/proteína)</label>
            <select id="mlog-portion" class="select">
              ${[[0.5, 'Metade (½ prato)'], [1, 'Conforme (1 prato)'], [1.5, 'Repeti um pouco (1½)'], [2, 'Repeti (2 pratos)']].map(([v, label]) => `<option value="${v}" ${Number(draft.portion || (draft.status === 'partial' ? 0.5 : 1)) === v ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </div>

          <div class="card-header" style="margin-top:6px; margin-bottom:6px;">
            <span class="form-label">Alimentos Realmente Consumidos</span>
            <button type="button" id="btn-mlog-add-food" class="btn btn-secondary btn-xs">+ Alimento</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr auto; gap:8px; margin-bottom:10px;">
            <select id="mlog-lib-select" class="select" aria-label="Biblioteca de alimentos">
              ${library.map((e) => `<option value="${e.id}">${escapeHtml(e.name)} (${e.quantity} ${escapeHtml(e.unit)} • ${e.kcal} kcal • ${e.protein} g)</option>`).join('')}
            </select>
            <button type="button" id="mlog-lib-add" class="btn btn-secondary btn-sm">+ Biblioteca</button>
          </div>
          <div class="list-stack" style="margin-bottom:12px;">
            ${draft.foods.length === 0 ? `
              <p class="card-subtitle">Nenhum alimento registrado.</p>
            ` : draft.foods.map((f, idx) => `
              <div class="food-edit-row">
                <input class="input" style="padding:8px;" placeholder="Alimento" data-f-idx="${idx}" data-f-key="name" value="${escapeHtml(f.name)}" />
                <input type="number" inputmode="decimal" step="any" min="0" class="input" style="padding:8px; text-align:center;" data-f-idx="${idx}" data-f-key="quantity" value="${f.quantity}" />
                <select class="select" style="padding:8px 4px;" data-f-idx="${idx}" data-f-key="unit">
                  ${UNITS.map((u) => `<option value="${u}" ${f.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-danger btn-xs" data-f-del="${idx}" aria-label="Remover alimento">✕</button>
              </div>
              <div class="food-macro-row">
                <label>kcal <input type="number" inputmode="decimal" step="any" min="0" class="input" data-f-idx="${idx}" data-f-key="kcal" value="${Math.round(Number(f.kcal) || 0)}" /></label>
                <label>proteína (g) <input type="number" inputmode="decimal" step="any" min="0" class="input" data-f-idx="${idx}" data-f-key="protein" value="${Math.round(Number(f.protein) || 0)}" /></label>
              </div>
            `).join('')}
          </div>

          <div class="card-header" style="margin-top:6px; margin-bottom:6px;">
            <span class="form-label">Substituições Realizadas</span>
            <button type="button" id="btn-mlog-add-sub" class="btn btn-secondary btn-xs">+ Substituição</button>
          </div>

          <div class="list-stack" style="margin-bottom:12px;">
            ${draft.substitutions.length === 0 ? `
              <p class="card-subtitle">Nenhuma substituição registrada.</p>
            ` : draft.substitutions.map((sub, idx) => `
              <div class="glass-surface" style="padding:8px;">
                <div style="display:grid; grid-template-columns:1fr 1fr 30px; gap:6px; align-items:center;">
                  <input class="input" style="padding:7px;" placeholder="Saiu (planejado)" data-s-idx="${idx}" data-s-key="from" value="${escapeHtml(sub.from)}" />
                  <input class="input" style="padding:7px;" placeholder="Entrou (consumido)" data-s-idx="${idx}" data-s-key="to" value="${escapeHtml(sub.to)}" />
                  <button type="button" class="btn btn-danger btn-xs" data-s-del="${idx}">✕</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="form-group">
            <label class="form-label">Observações do Consumo</label>
            <input id="mlog-notes" class="input" placeholder="Ex: Comi fora de casa, reduzi porção..." value="${escapeHtml(draft.notes || '')}" />
          </div>

          <button type="button" id="btn-save-mlog" class="btn btn-primary btn-block">Salvar Registro Alimentar</button>
        `;

        modal.querySelector('#close-mlog-modal').onclick = () => backdrop.classList.add('hidden');
        backdrop.onclick = (e) => {
          if (e.target === backdrop) backdrop.classList.add('hidden');
        };

        const nameInp = modal.querySelector('#mlog-name');
        if (nameInp) nameInp.oninput = (e) => { draft.name = e.target.value; };

        modal.querySelector('#mlog-status').onchange = (e) => {
          draft.status = e.target.value;
          if (draft.status !== 'pending' && draft.status !== 'missed' && !draft.actualTime) {
            draft.actualTime = getLocalTimeStr();
            const tInp = modal.querySelector('#mlog-actual-time');
            if (tInp) tInp.value = draft.actualTime;
          }
        };

        modal.querySelector('#mlog-actual-time').oninput = (e) => { draft.actualTime = e.target.value; };
        modal.querySelector('#mlog-notes').oninput = (e) => { draft.notes = e.target.value; };

        modal.querySelector('#mlog-lib-add').onclick = () => {
          const entry = library.find((e) => e.id === modal.querySelector('#mlog-lib-select').value);
          if (entry) { draft.foods.push(foodFromLibrary(entry)); draw(); }
        };
        const portionSel = modal.querySelector('#mlog-portion');
        if (portionSel) portionSel.onchange = (e) => { draft.portion = Number(e.target.value) || 1; };
        modal.querySelector('#btn-mlog-add-food').onclick = () => {
          draft.foods.push({ id: 'f-' + Date.now(), name: '', quantity: 100, unit: 'g' });
          draw();
        };

        modal.querySelectorAll('[data-f-del]').forEach((btn) => {
          btn.onclick = () => {
            draft.foods.splice(Number(btn.dataset.fDel), 1);
            draw();
          };
        });

        modal.querySelectorAll('[data-f-key]').forEach((el) => {
          const handler = (e) => {
            const idx = Number(el.dataset.fIdx);
            const key = el.dataset.fKey;
            const food = draft.foods[idx];
            if (['quantity', 'kcal', 'protein'].includes(key)) {
              food[key] = Math.max(0, Number(e.target.value) || 0);
              if (key === 'quantity' && food.kcalPerUnit) {
                food.kcal = Math.round(food.kcalPerUnit * food.quantity);
                food.protein = Math.round((food.proteinPerUnit || 0) * food.quantity);
                const kInp = modal.querySelector(`[data-f-idx="${idx}"][data-f-key="kcal"]`);
                const pInp = modal.querySelector(`[data-f-idx="${idx}"][data-f-key="protein"]`);
                if (kInp) kInp.value = food.kcal;
                if (pInp) pInp.value = food.protein;
              }
              if ((key === 'kcal' || key === 'protein') && food.quantity > 0) {
                food[key + 'PerUnit'] = food[key] / food.quantity;
              }
            } else {
              food[key] = e.target.value;
            }
          };
          el.oninput = handler;
          el.onchange = handler;
        });

        modal.querySelector('#btn-mlog-add-sub').onclick = () => {
          draft.substitutions.push({ from: '', to: '', note: '' });
          if (draft.status === 'completed' || draft.status === 'pending') {
            draft.status = 'substituted';
          }
          draw();
        };

        modal.querySelectorAll('[data-s-del]').forEach((btn) => {
          btn.onclick = () => {
            draft.substitutions.splice(Number(btn.dataset.sDel), 1);
            draw();
          };
        });

        modal.querySelectorAll('[data-s-key]').forEach((el) => {
          el.oninput = (e) => {
            const idx = Number(el.dataset.sIdx);
            draft.substitutions[idx][el.dataset.sKey] = e.target.value;
          };
        });

        modal.querySelector('#btn-save-mlog').onclick = async () => {
          draft.foods = draft.foods.filter((f) => String(f.name || '').trim() !== '');
          draft.substitutions = draft.substitutions.filter((s) => String(s.from || '').trim() || String(s.to || '').trim());
          draft.customized = true;
          try {
            const lib = await getFoodLibrary();
            const known = new Set(lib.map((e) => e.name.toLowerCase()));
            const additions = draft.foods.filter((f) => Number(f.kcal) > 0 && !known.has(String(f.name).toLowerCase()))
              .map((f) => ({ id: 'food-lib-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), name: f.name, quantity: f.quantity, unit: f.unit, kcal: Math.round(f.kcal), protein: Math.round(f.protein || 0) }));
            if (additions.length) await setSetting('food_library', [...lib, ...additions]);
          } catch (_) {}
          if (!String(draft.name || '').trim()) {
            draft.name = 'Refeição';
          }
          await putItem('meal_logs', draft);
          backdrop.classList.add('hidden');
          toastFn('Registro alimentar salvo!');
          onSaved();
        };
      }

      backdrop.classList.remove('hidden');
      draw();
    }

    // -----------------------------------------------------------------
    // ABA 2: PLANEJAMENTO ALIMENTAR SEMANAL
    // -----------------------------------------------------------------
    async function renderPlanTab(body) {
      const allPlans = await getAll('meal_plans');
      const dayPlans = allPlans
        .filter((p) => Array.isArray(p.daysOfWeek) && p.daysOfWeek.includes(selectedPlanWeekday))
        .sort((a, b) => (a.plannedTime || '99:99').localeCompare(b.plannedTime || '99:99'));

      const todayWeekday = new Date().getDay();

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Planejamento Semanal</h2>
              <p class="card-subtitle">${WEEKDAYS_FULL[selectedPlanWeekday]} • ${dayPlans.length} refeições</p>
            </div>
            <button type="button" id="btn-new-meal-plan" class="btn btn-primary btn-sm">+ Refeição</button>
          </div>

          <div class="day-pills-grid" style="margin-bottom:10px;">
            ${DISPLAY_DAY_ORDER.map((wd) => `
              <button type="button" class="day-pill ${selectedPlanWeekday === wd ? 'active' : ''}" data-plan-wd="${wd}">
                ${WEEKDAYS_SHORT[wd]}${wd === todayWeekday ? '•' : ''}
              </button>
            `).join('')}
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <button type="button" id="btn-copy-full-day" class="btn btn-secondary btn-sm">Copiar Dia Completo</button>
            <button type="button" id="btn-reuse-meal" class="btn btn-secondary btn-sm">Reutilizar Refeição</button>
          </div>
          <button type="button" id="btn-apply-meal-template-plan" class="btn btn-primary btn-block" style="margin-top:8px;">Usar modelo da minha rotina (5 refeições)</button>
          <p class="card-subtitle" style="margin-top:6px;">Plano do dia: ${fmtTotals(dayNutritionTotals(dayPlans.map((mp) => ({ ...mp, isExtra: false, status: 'pending', plannedSnapshot: { foods: mp.foods } }))).planned) || 'sem kcal cadastradas ainda'}</p>
        </div>

        ${dayPlans.length === 0 ? `
          <div class="glass-surface card" style="text-align:center;">
            <p class="card-subtitle" style="margin-bottom:10px;">Nenhuma refeição planejada para ${WEEKDAYS_FULL[selectedPlanWeekday]}.</p>
            <button type="button" id="btn-empty-new-plan" class="btn btn-primary btn-sm">+ Criar Refeição</button>
          </div>
        ` : `
          <div class="list-stack">
            ${dayPlans.map((mp) => {
              const isActive = mp.active !== false;
              const daysLabel = DISPLAY_DAY_ORDER
                .filter((d) => mp.daysOfWeek.includes(d))
                .map((d) => WEEKDAYS_SHORT[d])
                .join(', ');
              return `
                <div class="glass-surface card" style="opacity:${isActive ? '1' : '0.68'};">
                  <div class="card-header" style="margin-bottom:8px;">
                    <div>
                      <div style="display:flex; align-items:center; gap:6px; margin-bottom:4px;">
                        <span class="badge">${mp.plannedTime || '--:--'}</span>
                        <span class="badge ${isActive ? 'badge-success' : 'badge-muted'}">${isActive ? 'Ativa' : 'Desativada'}</span>
                      </div>
                      <h3 class="card-title">${escapeHtml(mp.name)}</h3>
                      <p class="card-subtitle" style="font-size:0.72rem;">Dias: ${daysLabel}</p>
                    </div>
                    <button type="button" class="btn btn-secondary btn-xs" data-toggle-plan="${mp.id}">
                      ${isActive ? 'Desativar' : 'Ativar'}
                    </button>
                  </div>

                  <div style="font-size:0.79rem; color:var(--text-secondary); padding:8px 10px; border-radius:10px; background:var(--bg-input); margin-bottom:6px;">
                    ${formatFoodsSummary(mp.foods)}
                  </div>

                  ${mp.notes ? `<p class="card-subtitle" style="margin-bottom:6px;">Obs: ${escapeHtml(mp.notes)}</p>` : ''}

                  <div class="meal-actions-row">
                    <button type="button" class="btn btn-secondary btn-xs" data-edit-plan="${mp.id}">Editar</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-dup-plan="${mp.id}">Duplicar</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-copy-plan="${mp.id}">Copiar p/ Dias</button>
                    <button type="button" class="btn btn-danger btn-xs" data-del-plan="${mp.id}">Excluir</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      `;

      body.querySelectorAll('[data-plan-wd]').forEach((btn) => {
        btn.onclick = () => {
          selectedPlanWeekday = Number(btn.dataset.planWd);
          renderPlanTab(body);
        };
      });

      const openNew = () => openMealPlanModal(null, selectedPlanWeekday, () => renderPlanTab(body), showToast);
      body.querySelector('#btn-new-meal-plan').onclick = openNew;
      const emptyBtn = body.querySelector('#btn-empty-new-plan');
      if (emptyBtn) emptyBtn.onclick = openNew;

      body.querySelector('#btn-apply-meal-template-plan').onclick = async () => {
        const added = await applyMealTemplate();
        showToast(added ? `Modelo aplicado: ${added} refeições criadas` : 'Modelo já estava aplicado');
        renderPlanTab(body);
      };
      body.querySelector('#btn-copy-full-day').onclick = () => {
        if (dayPlans.length === 0) {
          showToast('Este dia não possui refeições para copiar');
          return;
        }
        openCopyToWeekdaysModal({
          title: `Copiar Dia (${WEEKDAYS_FULL[selectedPlanWeekday]})`,
          subtitle: `${dayPlans.length} refeições serão copiadas para os dias escolhidos`,
          sourceWeekday: selectedPlanWeekday,
          onConfirm: async (targetDays) => {
            for (const targetWd of targetDays) {
              for (const src of dayPlans) {
                const clone = JSON.parse(JSON.stringify(src));
                clone.id = 'mp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
                clone.daysOfWeek = [targetWd];
                clone.createdAt = new Date().toISOString();
                clone.updatedAt = new Date().toISOString();
                await putItem('meal_plans', clone);
              }
            }
            showToast(`Planejamento copiado para ${targetDays.length} dia(s)!`);
            renderPlanTab(body);
          }
        });
      };

      body.querySelector('#btn-reuse-meal').onclick = () => {
        if (allPlans.length === 0) {
          showToast('Nenhuma refeição cadastrada para reutilizar');
          return;
        }
        openReuseMealModal(allPlans, selectedPlanWeekday, () => renderPlanTab(body), showToast);
      };

      body.querySelectorAll('[data-toggle-plan]').forEach((btn) => {
        btn.onclick = async () => {
          const item = allPlans.find((p) => p.id === btn.dataset.togglePlan);
          if (!item) return;
          item.active = item.active === false;
          item.updatedAt = new Date().toISOString();
          await putItem('meal_plans', item);
          showToast(item.active ? 'Refeição ativada' : 'Refeição desativada');
          renderPlanTab(body);
        };
      });

      body.querySelectorAll('[data-edit-plan]').forEach((btn) => {
        btn.onclick = () => {
          const item = allPlans.find((p) => p.id === btn.dataset.editPlan);
          openMealPlanModal(item, selectedPlanWeekday, () => renderPlanTab(body), showToast);
        };
      });

      body.querySelectorAll('[data-dup-plan]').forEach((btn) => {
        btn.onclick = async () => {
          const src = allPlans.find((p) => p.id === btn.dataset.dupPlan);
          if (!src) return;
          const copy = JSON.parse(JSON.stringify(src));
          copy.id = 'mp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          copy.name = `${src.name} (Cópia)`;
          copy.createdAt = new Date().toISOString();
          copy.updatedAt = new Date().toISOString();
          await putItem('meal_plans', copy);
          showToast('Refeição duplicada!');
          renderPlanTab(body);
        };
      });

      body.querySelectorAll('[data-copy-plan]').forEach((btn) => {
        btn.onclick = () => {
          const src = allPlans.find((p) => p.id === btn.dataset.copyPlan);
          if (!src) return;
          openCopyToWeekdaysModal({
            title: `Copiar "${src.name}"`,
            subtitle: 'Selecione os dias da semana de destino',
            sourceWeekday: selectedPlanWeekday,
            onConfirm: async (targetDays) => {
              for (const targetWd of targetDays) {
                const clone = JSON.parse(JSON.stringify(src));
                clone.id = 'mp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
                clone.daysOfWeek = [targetWd];
                clone.createdAt = new Date().toISOString();
                clone.updatedAt = new Date().toISOString();
                await putItem('meal_plans', clone);
              }
              showToast(`Refeição copiada para ${targetDays.length} dia(s)!`);
              renderPlanTab(body);
            }
          });
        };
      });

      body.querySelectorAll('[data-del-plan]').forEach((btn) => {
        btn.onclick = async () => {
          await deleteItem('meal_plans', btn.dataset.delPlan);
          showToast('Refeição excluída do planejamento futuro');
          renderPlanTab(body);
        };
      });
    }

    async function openMealPlanModal(existingPlan, defaultWeekday, onSaved, toastFn) {
      const library = await getFoodLibrary();
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      const draft = existingPlan
        ? JSON.parse(JSON.stringify(existingPlan))
        : {
            id: 'mp-' + Date.now(),
            name: '',
            plannedTime: '08:00',
            daysOfWeek: [defaultWeekday],
            active: true,
            notes: '',
            foods: [{ id: 'f-' + Date.now(), name: '', quantity: 100, unit: 'g' }],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };

      function draw() {
        modal.innerHTML = `
          <div class="card-header">
            <h2 class="card-title">${existingPlan ? 'Editar Refeição Planejada' : 'Nova Refeição Planejada'}</h2>
            <button type="button" id="close-mp-modal" class="icon-btn glass-btn">✕</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr 112px; gap:8px;">
            <div class="form-group">
              <label class="form-label">Nome da Refeição</label>
              <input id="mp-name" class="input" placeholder="Ex: Café da Manhã" value="${escapeHtml(draft.name)}" />
            </div>
            <div class="form-group">
              <label class="form-label">Horário</label>
              <input id="mp-time" type="time" class="input" value="${escapeHtml(draft.plannedTime || '08:00')}" />
            </div>
          </div>

          <div class="form-group">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <label class="form-label">Dias da Semana</label>
              <button type="button" id="mp-all-days" class="chip-btn" style="padding:3px 9px; font-size:0.7rem;">Todos os dias</button>
            </div>
            <div class="day-pills-grid">
              ${DISPLAY_DAY_ORDER.map((wd) => `
                <button type="button" class="day-pill ${draft.daysOfWeek.includes(wd) ? 'active' : ''}" data-mp-wd="${wd}">
                  ${WEEKDAYS_SHORT[wd]}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="card-header" style="margin-top:4px; margin-bottom:6px;">
            <span class="form-label">Alimentos Planejados</span>
            <button type="button" id="btn-mp-add-food" class="btn btn-secondary btn-xs">+ Alimento</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr auto; gap:8px; margin-bottom:10px;">
            <select id="mp-lib-select" class="select" aria-label="Biblioteca de alimentos">
              ${library.map((e) => `<option value="${e.id}">${escapeHtml(e.name)} (${e.quantity} ${escapeHtml(e.unit)} • ${e.kcal} kcal • ${e.protein} g)</option>`).join('')}
            </select>
            <button type="button" id="mp-lib-add" class="btn btn-secondary btn-sm">+ Biblioteca</button>
          </div>
          <div class="list-stack" style="margin-bottom:12px;">
            ${draft.foods.map((f, idx) => `
              <div class="food-edit-row">
                <input class="input" style="padding:8px;" placeholder="Nome do alimento" data-mpf-idx="${idx}" data-mpf-key="name" value="${escapeHtml(f.name)}" />
                <input type="number" inputmode="decimal" step="any" min="0" class="input" style="padding:8px; text-align:center;" data-mpf-idx="${idx}" data-mpf-key="quantity" value="${f.quantity}" />
                <select class="select" style="padding:8px 4px;" data-mpf-idx="${idx}" data-mpf-key="unit">
                  ${UNITS.map((u) => `<option value="${u}" ${f.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-danger btn-xs" data-mpf-del="${idx}" aria-label="Remover alimento">✕</button>
              </div>
              <div class="food-macro-row">
                <label>kcal <input type="number" inputmode="decimal" step="any" min="0" class="input" data-mpf-idx="${idx}" data-mpf-key="kcal" value="${Math.round(Number(f.kcal) || 0)}" /></label>
                <label>proteína (g) <input type="number" inputmode="decimal" step="any" min="0" class="input" data-mpf-idx="${idx}" data-mpf-key="protein" value="${Math.round(Number(f.protein) || 0)}" /></label>
              </div>
            `).join('')}
          </div>

          <div class="form-group">
            <label class="form-label">Observações</label>
            <input id="mp-notes" class="input" placeholder="Ex: Preparar na noite anterior" value="${escapeHtml(draft.notes || '')}" />
          </div>

          <label style="display:flex; justify-content:space-between; align-items:center; padding:8px 0 12px; cursor:pointer;">
            <span class="form-label" style="margin:0;">Refeição ativa no planejamento</span>
            <input id="mp-active" type="checkbox" ${draft.active !== false ? 'checked' : ''} />
          </label>

          <button type="button" id="btn-save-mp" class="btn btn-primary btn-block">Salvar Planejamento</button>
        `;

        modal.querySelector('#close-mp-modal').onclick = () => backdrop.classList.add('hidden');
        backdrop.onclick = (e) => {
          if (e.target === backdrop) backdrop.classList.add('hidden');
        };

        modal.querySelector('#mp-name').oninput = (e) => { draft.name = e.target.value; };
        modal.querySelector('#mp-time').oninput = (e) => { draft.plannedTime = e.target.value; };
        modal.querySelector('#mp-notes').oninput = (e) => { draft.notes = e.target.value; };
        modal.querySelector('#mp-active').onchange = (e) => { draft.active = e.target.checked; };

        modal.querySelector('#mp-all-days').onclick = () => {
          draft.daysOfWeek = [0, 1, 2, 3, 4, 5, 6];
          draw();
        };

        modal.querySelectorAll('[data-mp-wd]').forEach((btn) => {
          btn.onclick = () => {
            const wd = Number(btn.dataset.mpWd);
            if (draft.daysOfWeek.includes(wd)) {
              draft.daysOfWeek = draft.daysOfWeek.filter((d) => d !== wd);
            } else {
              draft.daysOfWeek.push(wd);
            }
            draw();
          };
        });

        modal.querySelector('#mp-lib-add').onclick = () => {
          const entry = library.find((e) => e.id === modal.querySelector('#mp-lib-select').value);
          if (entry) { draft.foods.push(foodFromLibrary(entry)); draw(); }
        };
        modal.querySelector('#btn-mp-add-food').onclick = () => {
          draft.foods.push({ id: 'f-' + Date.now(), name: '', quantity: 100, unit: 'g' });
          draw();
        };

        modal.querySelectorAll('[data-mpf-del]').forEach((btn) => {
          btn.onclick = () => {
            draft.foods.splice(Number(btn.dataset.mpfDel), 1);
            draw();
          };
        });

        modal.querySelectorAll('[data-mpf-key]').forEach((el) => {
          const handler = (e) => {
            const idx = Number(el.dataset.mpfIdx);
            const key = el.dataset.mpfKey;
            const food = draft.foods[idx];
            if (['quantity', 'kcal', 'protein'].includes(key)) {
              food[key] = Math.max(0, Number(e.target.value) || 0);
              if (key === 'quantity' && food.kcalPerUnit) {
                food.kcal = Math.round(food.kcalPerUnit * food.quantity);
                food.protein = Math.round((food.proteinPerUnit || 0) * food.quantity);
                const kInp = modal.querySelector(`[data-mpf-idx="${idx}"][data-mpf-key="kcal"]`);
                const pInp = modal.querySelector(`[data-mpf-idx="${idx}"][data-mpf-key="protein"]`);
                if (kInp) kInp.value = food.kcal;
                if (pInp) pInp.value = food.protein;
              }
              if ((key === 'kcal' || key === 'protein') && food.quantity > 0) {
                food[key + 'PerUnit'] = food[key] / food.quantity;
              }
            } else {
              food[key] = e.target.value;
            }
          };
          el.oninput = handler;
          el.onchange = handler;
        });

        modal.querySelector('#btn-save-mp').onclick = async () => {
          if (!draft.name.trim()) {
            toastFn('Informe o nome da refeição');
            return;
          }
          if (!draft.daysOfWeek.length) {
            toastFn('Selecione pelo menos 1 dia da semana');
            return;
          }
          draft.foods = draft.foods.filter((f) => String(f.name || '').trim() !== '');
          draft.updatedAt = new Date().toISOString();
          await putItem('meal_plans', draft);
          backdrop.classList.add('hidden');
          toastFn('Planejamento alimentar salvo!');
          onSaved();
        };
      }

      backdrop.classList.remove('hidden');
      draw();
    }

    function openCopyToWeekdaysModal({ title, subtitle, sourceWeekday, onConfirm }) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');
      const selectedTargets = new Set();

      function draw() {
        modal.innerHTML = `
          <div class="card-header">
            <div>
              <h2 class="card-title">${escapeHtml(title)}</h2>
              <p class="card-subtitle">${escapeHtml(subtitle)}</p>
            </div>
            <button type="button" id="close-copy-modal" class="icon-btn glass-btn">✕</button>
          </div>

          <div class="form-group">
            <label class="form-label">Selecione os dias de destino</label>
            <div class="day-pills-grid">
              ${DISPLAY_DAY_ORDER.map((wd) => `
                <button type="button" class="day-pill ${selectedTargets.has(wd) ? 'active' : ''}" data-copy-target="${wd}">
                  ${WEEKDAYS_SHORT[wd]}
                </button>
              `).join('')}
            </div>
          </div>

          <div style="display:flex; gap:8px; margin-bottom:12px;">
            <button type="button" id="copy-select-weekdays" class="chip-btn">Seg a Sex</button>
            <button type="button" id="copy-select-all" class="chip-btn">Todos (exceto origem)</button>
          </div>

          <button type="button" id="btn-confirm-copy-days" class="btn btn-primary btn-block">Confirmar Cópia</button>
        `;

        modal.querySelector('#close-copy-modal').onclick = () => backdrop.classList.add('hidden');
        backdrop.onclick = (e) => {
          if (e.target === backdrop) backdrop.classList.add('hidden');
        };

        modal.querySelectorAll('[data-copy-target]').forEach((btn) => {
          btn.onclick = () => {
            const wd = Number(btn.dataset.copyTarget);
            if (selectedTargets.has(wd)) selectedTargets.delete(wd);
            else selectedTargets.add(wd);
            draw();
          };
        });

        modal.querySelector('#copy-select-weekdays').onclick = () => {
          [1, 2, 3, 4, 5].forEach((d) => { if (d !== sourceWeekday) selectedTargets.add(d); });
          draw();
        };

        modal.querySelector('#copy-select-all').onclick = () => {
          [0, 1, 2, 3, 4, 5, 6].forEach((d) => { if (d !== sourceWeekday) selectedTargets.add(d); });
          draw();
        };

        modal.querySelector('#btn-confirm-copy-days').onclick = async () => {
          if (selectedTargets.size === 0) {
            showToast('Escolha ao menos 1 dia de destino');
            return;
          }
          backdrop.classList.add('hidden');
          await onConfirm(Array.from(selectedTargets));
        };
      }

      backdrop.classList.remove('hidden');
      draw();
    }

    function openReuseMealModal(allPlans, targetWeekday, onReused, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      modal.innerHTML = `
        <div class="card-header">
          <div>
            <h2 class="card-title">Reutilizar Refeição</h2>
            <p class="card-subtitle">Adicionar a ${WEEKDAYS_FULL[targetWeekday]}</p>
          </div>
          <button type="button" id="close-reuse-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="list-stack">
          ${allPlans.map((mp) => `
            <div class="glass-surface item-row">
              <div>
                <div style="font-weight:700; font-size:0.86rem;">${mp.plannedTime} • ${escapeHtml(mp.name)}</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">${formatFoodsSummary(mp.foods)}</div>
              </div>
              <button type="button" class="btn btn-primary btn-xs" data-reuse-id="${mp.id}">Aplicar</button>
            </div>
          `).join('')}
        </div>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-reuse-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelectorAll('[data-reuse-id]').forEach((btn) => {
        btn.onclick = async () => {
          const src = allPlans.find((p) => p.id === btn.dataset.reuseId);
          if (!src) return;
          const clone = JSON.parse(JSON.stringify(src));
          clone.id = 'mp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          clone.daysOfWeek = [targetWeekday];
          clone.active = true;
          clone.createdAt = new Date().toISOString();
          clone.updatedAt = new Date().toISOString();
          await putItem('meal_plans', clone);
          backdrop.classList.add('hidden');
          toastFn(`"${src.name}" adicionada a ${WEEKDAYS_FULL[targetWeekday]}!`);
          onReused();
        };
      });
    }

    // -----------------------------------------------------------------
    // ABA 3: HISTÓRICO ALIMENTAR, CALENDÁRIO & CONSISTÊNCIA
    // -----------------------------------------------------------------
    async function renderHistoryTab(body) {
      const todayKey = getLocalDateKey();

      // Calcula resumo semanal (últimos 7 dias incluindo hoje)
      const weeklySeries = [];
      let allWeekMeals = [];
      for (let i = 6; i >= 0; i--) {
        const dKey = shiftDateKey(todayKey, -i);
        const dMeals = await getDayMeals(dKey);
        const dSum = summarizeMealsList(dMeals);
        allWeekMeals = allWeekMeals.concat(dMeals);
        const dt = parseLocalDateKey(dKey);
        weeklySeries.push({
          label: WEEKDAYS_SHORT[dt.getDay()],
          value: dSum.consistencyPct,
          planned: dSum.plannedCount
        });
      }
      const weekSummary = summarizeMealsList(allWeekMeals);

      // Dados do mês selecionado no calendário
      const year = calendarMonth.getFullYear();
      const month = calendarMonth.getMonth();
      const firstDayWeekday = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const monthLabel = calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

      const dayIndicators = {};
      for (let d = 1; d <= daysInMonth; d++) {
        const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (key <= todayKey) {
          const dMeals = await getDayMeals(key);
          const dSum = summarizeMealsList(dMeals);
          if (dSum.plannedCount > 0) {
            dayIndicators[key] = dSum.consistencyPct >= 80 ? 'high' : dSum.consistencyPct >= 45 ? 'mid' : 'low';
          }
        }
      }

      const inspectedMeals = await getDayMeals(historySelectedDate);
      const inspectedSummary = summarizeMealsList(inspectedMeals);
      const inspectedDt = parseLocalDateKey(historySelectedDate);

      const cells = [];
      for (let b = 0; b < firstDayWeekday; b++) {
        cells.push(`<div class="cal-day empty"></div>`);
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const ind = dayIndicators[key] || '';
        cells.push(`
          <button type="button" class="cal-day ${key === todayKey ? 'today' : ''} ${key === historySelectedDate ? 'selected' : ''}" data-cal-day="${key}">
            <span>${d}</span>
            <span class="cal-indicator ${ind}"></span>
          </button>
        `);
      }

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Resumo Semanal (7 dias)</h2>
              <p class="card-subtitle">Consistência alimentar no período</p>
            </div>
            <span class="badge">${weekSummary.consistencyPct}% consistência</span>
          </div>

          <div class="kpi-grid" style="margin-bottom:10px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.plannedCount}</span>
              <span class="kpi-label">Planejadas</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.completed}</span>
              <span class="kpi-label">Conforme Plano</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.substituted}</span>
              <span class="kpi-label">c/ Substituição</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.partial}</span>
              <span class="kpi-label">Parciais</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.missed}</span>
              <span class="kpi-label">Não Realizadas</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${weekSummary.consistencyPct}%</span>
              <span class="kpi-label">Consistência</span>
            </div>
          </div>

          ${renderNutritionConsistencyChartSVG(weeklySeries)}
        </div>

        <div class="glass-surface card">
          <div class="card-header">
            <button type="button" id="cal-prev-month" class="btn btn-secondary btn-sm">◀</button>
            <h3 class="card-title" style="text-transform:capitalize;">${monthLabel}</h3>
            <button type="button" id="cal-next-month" class="btn btn-secondary btn-sm">▶</button>
          </div>

          <div class="cal-grid">
            ${WEEKDAYS_SHORT.map((w) => `<div class="cal-head">${w}</div>`).join('')}
            ${cells.join('')}
          </div>
        </div>

        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Resumo Diário • ${inspectedDt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}</h3>
              <p class="card-subtitle">Registro histórico imutável</p>
            </div>
            <button type="button" id="btn-open-day-log" class="btn btn-secondary btn-xs">Editar / Corrigir</button>
          </div>

          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
            <span class="badge">Planejadas: ${inspectedSummary.plannedCount}</span>
            <span class="badge badge-success">Conformes: ${inspectedSummary.completed}</span>
            <span class="badge">Substituídas: ${inspectedSummary.substituted}</span>
            <span class="badge badge-warning">Parciais: ${inspectedSummary.partial}</span>
            <span class="badge badge-danger">Não realizadas: ${inspectedSummary.missed}</span>
            <span class="badge">Consistência: ${inspectedSummary.consistencyPct}%</span>
          </div>

          ${inspectedMeals.length === 0 ? `
            <p class="card-subtitle">Nenhuma refeição registrada neste dia.</p>
          ` : `
            <div class="list-stack">
              ${inspectedMeals.map((m) => {
                const stInfo = MEAL_STATUS[m.status || 'pending'] || MEAL_STATUS.pending;
                return `
                  <div style="padding:8px 10px; border-radius:10px; background:var(--bg-input); font-size:0.79rem;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px;">
                      <strong>${m.actualTime || m.plannedTime || '--:--'} • ${escapeHtml(m.name)}</strong>
                      <span class="badge ${stInfo.badgeClass}">${stInfo.label}</span>
                    </div>
                    <div style="color:var(--text-secondary);">${formatFoodsSummary(m.foods)}</div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <div class="glass-surface card">
          <h3 class="card-title" style="margin-bottom:6px;">Como a consistência alimentar é calculada</h3>
          <p class="card-subtitle" style="line-height:1.45;">
            O percentual considera apenas as refeições planejadas do período, atribuindo pesos transparentes a cada estado:<br/>
            • <strong>Realizada conforme planejado:</strong> 100% (peso 1,0)<br/>
            • <strong>Realizada com substituições:</strong> 85% (peso 0,85)<br/>
            • <strong>Realizada parcialmente:</strong> 50% (peso 0,5)<br/>
            • <strong>Não realizada ou Pendente:</strong> 0% (peso 0,0)<br/>
            Fórmula: <em>((Conformes × 1,0) + (Substituídas × 0,85) + (Parciais × 0,5)) ÷ Total Planejadas × 100</em>.
          </p>
        </div>
      `;

      body.querySelector('#cal-prev-month').onclick = () => {
        calendarMonth = new Date(year, month - 1, 1);
        renderHistoryTab(body);
      };
      body.querySelector('#cal-next-month').onclick = () => {
        calendarMonth = new Date(year, month + 1, 1);
        renderHistoryTab(body);
      };
      body.querySelectorAll('[data-cal-day]').forEach((btn) => {
        btn.onclick = () => {
          historySelectedDate = btn.dataset.calDay;
          renderHistoryTab(body);
        };
      });
      body.querySelector('#btn-open-day-log').onclick = () => {
        selectedDate = historySelectedDate;
        activeTab = 'daily';
        render();
      };
    }

    await render();
  }

  window.Atlas.nutrition = {
    MEAL_STATUS,
    ensureHistoricalMealSnapshots,
    getDayMeals,
    summarizeMealsList,
    computeTodayNutritionSummary,
    renderNutritionView,
    getFoodLibrary,
    getNutritionTargets,
    foodsTotals,
    mealActualTotals,
    dayNutritionTotals,
    applyMealTemplate,
    DEFAULT_FOOD_LIBRARY,
    DEFAULT_TARGETS
  };
})();
