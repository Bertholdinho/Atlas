(function () {
  window.Atlas = window.Atlas || {};
  const {
    getAll,
    putItem,
    deleteItem,
    getSetting,
    setSetting,
    getLocalDateKey,
    getLocalTimeStr,
    parseLocalDateKey,
    shiftDateKey
  } = window.Atlas.db;
  const { renderHydrationRingSVG, renderHydrationBarChartSVG } = window.Atlas.charts;

  const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function addWaterEntry({ dateKey, amountMl, time, note }) {
    const cleanAmount = Math.max(1, Math.round(Number(amountMl) || 0));
    if (!cleanAmount) return null;
    const dKey = dateKey || getLocalDateKey();
    const tStr = time || getLocalTimeStr();
    const entry = {
      id: 'hyd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      date: dKey,
      time: tStr,
      timestamp: `${dKey}T${tStr}:00`,
      amountMl: cleanAmount,
      note: String(note || '').trim()
    };
    await putItem('hydration_logs', entry);
    return entry;
  }

  async function computeHydrationSummaryForDate(dateKey) {
    const targetDate = dateKey || getLocalDateKey();
    const [logs, goalMl] = await Promise.all([
      getAll('hydration_logs'),
      getSetting('hydration_goal_ml', 2500)
    ]);
    const dayLogs = logs
      .filter((l) => l.date === targetDate)
      .sort((a, b) => (b.time || '').localeCompare(a.time || ''));

    const consumedMl = dayLogs.reduce((acc, l) => acc + (Number(l.amountMl) || 0), 0);
    const safeGoal = Math.max(1, Number(goalMl) || 2500);
    const percentage = Math.round((consumedMl / safeGoal) * 100);
    const remainingMl = Math.max(0, safeGoal - consumedMl);

    return {
      dateKey: targetDate,
      goalMl: safeGoal,
      consumedMl,
      percentage,
      remainingMl,
      logs: dayLogs
    };
  }

  async function renderHydrationView(container, { showToast }) {
    let selectedDate = getLocalDateKey();
    let reportTab = 'daily';
    let reportMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    async function render() {
      const todayKey = getLocalDateKey();
      const summary = await computeHydrationSummaryForDate(selectedDate);
      const dt = parseLocalDateKey(selectedDate);
      const isToday = selectedDate === todayKey;
      const dateTitle = isToday
        ? `Hoje • ${dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}`
        : dt.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

      container.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:10px;">
            <button type="button" id="hyd-prev-day" class="btn btn-secondary btn-sm">◀</button>
            <div style="text-align:center;">
              <h2 class="card-title">${dateTitle}</h2>
              ${!isToday ? `<button type="button" id="hyd-go-today" class="chip-btn" style="margin-top:4px;">Voltar para Hoje</button>` : `<span class="card-subtitle">Controle diário de hidratação</span>`}
            </div>
            <button type="button" id="hyd-next-day" class="btn btn-secondary btn-sm">▶</button>
          </div>

          <div style="display:flex; align-items:center; gap:14px; margin-bottom:14px;">
            <div style="flex-shrink:0;">
              ${renderHydrationRingSVG(summary.consumedMl, summary.goalMl)}
            </div>
            <div style="flex:1; display:flex; flex-direction:column; gap:6px;">
              <div>
                <span class="card-subtitle">Consumido</span>
                <div style="font-size:1.35rem; font-weight:800; color:var(--accent);">${summary.consumedMl.toLocaleString('pt-BR')} ml</div>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:0.78rem;">
                <span style="color:var(--text-secondary);">Meta diária:</span>
                <strong>${summary.goalMl.toLocaleString('pt-BR')} ml</strong>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:0.78rem;">
                <span style="color:var(--text-secondary);">${summary.remainingMl > 0 ? 'Restante:' : 'Excedente:'}</span>
                <strong style="color:${summary.remainingMl === 0 ? 'var(--success)' : 'var(--text-primary)'};">
                  ${summary.remainingMl > 0
                    ? `${summary.remainingMl.toLocaleString('pt-BR')} ml`
                    : `+${(summary.consumedMl - summary.goalMl).toLocaleString('pt-BR')} ml`}
                </strong>
              </div>
              <button type="button" id="btn-edit-hyd-goal" class="btn btn-secondary btn-xs" style="align-self:flex-start; margin-top:2px;">
                Alterar Meta (${summary.goalMl} ml)
              </button>
            </div>
          </div>

          <span class="form-label" style="display:block; margin-bottom:6px;">Adicionar Consumo Rápido</span>
          <div class="water-quick-grid">
            <button type="button" class="water-btn primary" data-quick-ml="150">
              <span>+150 ml</span>
              <span style="font-size:0.66rem; opacity:0.8;">Copo P</span>
            </button>
            <button type="button" class="water-btn primary" data-quick-ml="250">
              <span>+250 ml</span>
              <span style="font-size:0.66rem; opacity:0.8;">Copo M</span>
            </button>
            <button type="button" class="water-btn primary" data-quick-ml="500">
              <span>+500 ml</span>
              <span style="font-size:0.66rem; opacity:0.8;">Garrafa</span>
            </button>
            <button type="button" id="btn-custom-water" class="water-btn">
              <span>+ Outro</span>
              <span style="font-size:0.66rem; color:var(--text-secondary);">Manual</span>
            </button>
          </div>
        </div>

        <div class="sub-tabs" role="tablist">
          <button type="button" class="sub-tab ${reportTab === 'daily' ? 'active' : ''}" data-hyd-tab="daily">Registros (${summary.logs.length})</button>
          <button type="button" class="sub-tab ${reportTab === 'weekly' ? 'active' : ''}" data-hyd-tab="weekly">Semanal</button>
          <button type="button" class="sub-tab ${reportTab === 'monthly' ? 'active' : ''}" data-hyd-tab="monthly">Mensal</button>
        </div>

        <div id="hyd-report-body" class="list-stack"></div>
      `;

      container.querySelector('#hyd-prev-day').onclick = () => {
        selectedDate = shiftDateKey(selectedDate, -1);
        render();
      };
      container.querySelector('#hyd-next-day').onclick = () => {
        selectedDate = shiftDateKey(selectedDate, 1);
        render();
      };
      const goTodayBtn = container.querySelector('#hyd-go-today');
      if (goTodayBtn) {
        goTodayBtn.onclick = () => {
          selectedDate = getLocalDateKey();
          render();
        };
      }

      container.querySelector('#btn-edit-hyd-goal').onclick = () =>
        openGoalModal(summary.goalMl, render, showToast);

      container.querySelectorAll('[data-quick-ml]').forEach((btn) => {
        btn.onclick = async () => {
          const ml = Number(btn.dataset.quickMl);
          await addWaterEntry({
            dateKey: selectedDate,
            amountMl: ml,
            time: getLocalTimeStr(),
            note: ml === 150 ? 'Copo 150 ml' : ml === 250 ? 'Copo 250 ml' : 'Garrafa 500 ml'
          });
          showToast(`+${ml} ml registrados às ${getLocalTimeStr()}`);
          render();
        };
      });

      container.querySelector('#btn-custom-water').onclick = () =>
        openWaterEntryModal(null, selectedDate, render, showToast);

      container.querySelectorAll('[data-hyd-tab]').forEach((btn) => {
        btn.onclick = () => {
          reportTab = btn.dataset.hydTab;
          render();
        };
      });

      const reportBody = container.querySelector('#hyd-report-body');
      if (reportTab === 'daily') {
        renderDailyLogsList(reportBody, summary.logs, render, showToast);
      } else if (reportTab === 'weekly') {
        await renderWeeklyHydrationReport(reportBody, summary.goalMl);
      } else {
        await renderMonthlyHydrationReport(reportBody, summary.goalMl);
      }
    }

    function renderDailyLogsList(targetEl, logs, onChanged, toastFn) {
      if (logs.length === 0) {
        targetEl.innerHTML = `
          <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
            Nenhum consumo de água registrado nesta data. Use os botões acima para adicionar.
          </div>
        `;
        return;
      }

      targetEl.innerHTML = logs.map((item) => `
        <div class="glass-surface item-row">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="badge">${escapeHtml(item.time || '--:--')}</span>
              <strong style="font-size:0.95rem; color:var(--accent);">${Number(item.amountMl).toLocaleString('pt-BR')} ml</strong>
            </div>
            ${item.note ? `<div style="font-size:0.74rem; color:var(--text-secondary); margin-top:3px;">${escapeHtml(item.note)}</div>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-xs" data-edit-hyd="${item.id}">Editar</button>
            <button type="button" class="btn btn-danger btn-xs" data-del-hyd="${item.id}">✕</button>
          </div>
        </div>
      `).join('');

      targetEl.querySelectorAll('[data-edit-hyd]').forEach((btn) => {
        btn.onclick = () => {
          const item = logs.find((l) => l.id === btn.dataset.editHyd);
          if (item) openWaterEntryModal(item, item.date, onChanged, toastFn);
        };
      });

      targetEl.querySelectorAll('[data-del-hyd]').forEach((btn) => {
        btn.onclick = async () => {
          await deleteItem('hydration_logs', btn.dataset.delHyd);
          toastFn('Registro de água excluído');
          onChanged();
        };
      });
    }

    async function renderWeeklyHydrationReport(targetEl, goalMl) {
      const allLogs = await getAll('hydration_logs');
      const todayKey = getLocalDateKey();
      const series = [];
      let totalWeekMl = 0;
      let daysMet = 0;

      for (let i = 6; i >= 0; i--) {
        const dKey = shiftDateKey(todayKey, -i);
        const dayTotal = allLogs
          .filter((l) => l.date === dKey)
          .reduce((acc, l) => acc + (Number(l.amountMl) || 0), 0);
        totalWeekMl += dayTotal;
        if (dayTotal >= goalMl) daysMet += 1;
        const dt = parseLocalDateKey(dKey);
        series.push({
          dateKey: dKey,
          label: WEEKDAYS_SHORT[dt.getDay()],
          value: dayTotal
        });
      }

      const avgDailyMl = Math.round(totalWeekMl / 7);
      const adherencePct = Math.round((daysMet / 7) * 100);

      targetEl.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Relatório Semanal (7 dias)</h3>
              <p class="card-subtitle">Linha tracejada = meta diária (${goalMl} ml)</p>
            </div>
            <span class="badge">${daysMet}/7 metas</span>
          </div>

          <div class="kpi-grid" style="margin-bottom:12px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${(totalWeekMl / 1000).toFixed(1)}L</span>
              <span class="kpi-label">Total 7 dias</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${avgDailyMl}</span>
              <span class="kpi-label">Média ml/dia</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${adherencePct}%</span>
              <span class="kpi-label">Cumprimento</span>
            </div>
          </div>

          ${renderHydrationBarChartSVG(series, goalMl)}
        </div>
      `;
    }

    async function renderMonthlyHydrationReport(targetEl, goalMl) {
      const allLogs = await getAll('hydration_logs');
      const year = reportMonth.getFullYear();
      const month = reportMonth.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const monthLabel = reportMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      const todayKey = getLocalDateKey();

      const series = [];
      let totalMonthMl = 0;
      let daysMet = 0;
      let elapsedDays = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dayTotal = allLogs
          .filter((l) => l.date === dKey)
          .reduce((acc, l) => acc + (Number(l.amountMl) || 0), 0);
        totalMonthMl += dayTotal;
        if (dKey <= todayKey) {
          elapsedDays += 1;
          if (dayTotal >= goalMl) daysMet += 1;
        }
        series.push({
          dateKey: dKey,
          label: d === 1 || d % 5 === 0 ? String(d) : '',
          value: dayTotal
        });
      }

      const avgDailyMl = elapsedDays > 0 ? Math.round(totalMonthMl / elapsedDays) : 0;
      const adherencePct = elapsedDays > 0 ? Math.round((daysMet / elapsedDays) * 100) : 0;

      targetEl.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <button type="button" id="hyd-m-prev" class="btn btn-secondary btn-sm">◀</button>
            <div style="text-align:center;">
              <h3 class="card-title" style="text-transform:capitalize;">${monthLabel}</h3>
              <p class="card-subtitle">Relatório Mensal de Hidratação</p>
            </div>
            <button type="button" id="hyd-m-next" class="btn btn-secondary btn-sm">▶</button>
          </div>

          <div class="kpi-grid" style="margin-bottom:12px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${(totalMonthMl / 1000).toFixed(1)}L</span>
              <span class="kpi-label">Total Mês</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${avgDailyMl}</span>
              <span class="kpi-label">Média ml/dia</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${daysMet}d (${adherencePct}%)</span>
              <span class="kpi-label">Dias na Meta</span>
            </div>
          </div>

          ${renderHydrationBarChartSVG(series, goalMl)}
        </div>
      `;

      targetEl.querySelector('#hyd-m-prev').onclick = () => {
        reportMonth = new Date(year, month - 1, 1);
        renderMonthlyHydrationReport(targetEl, goalMl);
      };
      targetEl.querySelector('#hyd-m-next').onclick = () => {
        reportMonth = new Date(year, month + 1, 1);
        renderMonthlyHydrationReport(targetEl, goalMl);
      };
    }

    function openGoalModal(currentGoal, onSaved, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">Meta Diária de Hidratação</h2>
          <button type="button" id="close-goal-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Atalhos Rápidos</label>
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px;">
            ${[2000, 2500, 3000, 3500].map((v) => `
              <button type="button" class="chip-btn" data-preset-goal="${v}">${v} ml</button>
            `).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Meta Personalizada (ml)</label>
          <input id="inp-hyd-goal" type="number" inputmode="decimal" min="500" max="10000" step="50" class="input" value="${currentGoal}" />
        </div>

        <button type="button" id="btn-save-hyd-goal" class="btn btn-primary btn-block">Salvar Meta</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-goal-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      const inp = modal.querySelector('#inp-hyd-goal');
      modal.querySelectorAll('[data-preset-goal]').forEach((btn) => {
        btn.onclick = () => { inp.value = btn.dataset.presetGoal; };
      });

      modal.querySelector('#btn-save-hyd-goal').onclick = async () => {
        const val = Math.max(250, Math.round(Number(inp.value) || 2500));
        await setSetting('hydration_goal_ml', val);
        backdrop.classList.add('hidden');
        toastFn(`Meta diária atualizada para ${val.toLocaleString('pt-BR')} ml`);
        onSaved();
      };
    }

    function openWaterEntryModal(existingEntry, dateKey, onSaved, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      const draft = existingEntry
        ? JSON.parse(JSON.stringify(existingEntry))
        : {
            id: null,
            date: dateKey,
            time: getLocalTimeStr(),
            amountMl: 300,
            note: ''
          };

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">${existingEntry ? 'Editar Registro de Água' : 'Registrar Consumo Personalizado'}</h2>
          <button type="button" id="close-water-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div style="display:grid; grid-template-columns:1fr 120px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Quantidade (ml)</label>
            <input id="inp-water-ml" type="number" inputmode="decimal" min="10" max="5000" step="10" class="input" value="${draft.amountMl}" />
          </div>
          <div class="form-group">
            <label class="form-label">Horário</label>
            <input id="inp-water-time" type="time" class="input" value="${escapeHtml(draft.time)}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Observação (opcional)</label>
          <input id="inp-water-note" class="input" placeholder="Ex: Garrafa da academia" value="${escapeHtml(draft.note || '')}" />
        </div>

        <button type="button" id="btn-save-water-entry" class="btn btn-primary btn-block">Salvar Registro</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-water-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelector('#btn-save-water-entry').onclick = async () => {
        const ml = Math.max(1, Math.round(Number(modal.querySelector('#inp-water-ml').value) || 0));
        const time = modal.querySelector('#inp-water-time').value || getLocalTimeStr();
        const note = modal.querySelector('#inp-water-note').value || '';

        if (!ml) {
          toastFn('Informe uma quantidade válida em ml');
          return;
        }

        if (draft.id) {
          draft.amountMl = ml;
          draft.time = time;
          draft.timestamp = `${draft.date}T${time}:00`;
          draft.note = note.trim();
          await putItem('hydration_logs', draft);
          toastFn('Registro atualizado!');
        } else {
          await addWaterEntry({ dateKey: draft.date, amountMl: ml, time, note });
          toastFn(`+${ml} ml registrados!`);
        }

        backdrop.classList.add('hidden');
        onSaved();
      };
    }

    await render();
  }

  window.Atlas.hydration = {
    addWaterEntry,
    computeHydrationSummaryForDate,
    renderHydrationView
  };
})();
