(function () {
  window.Atlas = window.Atlas || {};
  const {
    getAll,
    getSetting,
    getLocalDateKey,
    parseLocalDateKey,
    shiftDateKey,
    formatDateBR
  } = window.Atlas.db;
  const {
    renderVolumeBarChartSVG,
    renderMuscleBarsSVG,
    renderExerciseProgressSVG,
    renderTimelineLineChartSVG,
    renderPeriodBarsChartSVG
  } = window.Atlas.charts;
  const { sortChronologicalAsc, resolvePeriodBounds } = window.Atlas.body;
  const { getDayMeals, summarizeMealsList } = window.Atlas.nutrition;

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

  // Função preservada para o Painel Inicial (7 dias + progresso recente de carga)
  async function computeAnalyticsData() {
    const sessions = (await getAll('sessions')).sort((a, b) => new Date(a.date) - new Date(b.date));

    const totalSessions = sessions.length;
    const totalVolume = sessions.reduce((acc, s) => acc + (s.totalVolume || 0), 0);
    const totalSets = sessions.reduce((acc, s) => acc + (s.setsCompleted || 0), 0);

    const todayKey = getLocalDateKey();
    const dailySeries = [];
    for (let i = 6; i >= 0; i--) {
      const key = shiftDateKey(todayKey, -i);
      const dt = parseLocalDateKey(key);
      const label = dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      const vol = sessions
        .filter((s) => getLocalDateKey(s.date) === key)
        .reduce((acc, s) => acc + (s.totalVolume || 0), 0);
      dailySeries.push({ label, value: vol });
    }

    const muscleVolume = {};
    const prMap = {};
    const exerciseHistory = {};

    for (const s of sessions) {
      const dateLabel = formatDateBR(getLocalDateKey(s.date), false);
      for (const item of s.items || []) {
        const mg = item.muscleGroup || 'Geral';
        let sessionMaxW = 0;
        let sessionBest1RM = 0;

        for (const set of item.sets || []) {
          const w = Number(set.weight) || 0;
          const r = Number(set.reps) || 0;
          muscleVolume[mg] = (muscleVolume[mg] || 0) + w * r;

          const est1RM = Math.round(w * (1 + r / 30));
          if (w > sessionMaxW) sessionMaxW = w;
          if (est1RM > sessionBest1RM) sessionBest1RM = est1RM;

          if (!prMap[item.exerciseId] || w > prMap[item.exerciseId].maxWeight) {
            prMap[item.exerciseId] = {
              exerciseId: item.exerciseId,
              exerciseName: item.exerciseName,
              muscleGroup: mg,
              maxWeight: w,
              reps: r,
              est1RM
            };
          }
        }

        if (sessionMaxW > 0) {
          exerciseHistory[item.exerciseId] = exerciseHistory[item.exerciseId] || {
            name: item.exerciseName,
            points: []
          };
          exerciseHistory[item.exerciseId].points.push({
            dateLabel,
            maxWeight: sessionMaxW,
            est1RM: sessionBest1RM
          });
        }
      }
    }

    // Calcula destaque de progressão real entre sessões de exercícios com >= 2 sessões
    const loadProgressions = [];
    for (const [exId, info] of Object.entries(exerciseHistory)) {
      if (info.points.length >= 2) {
        const first = info.points[0];
        const last = info.points[info.points.length - 1];
        const diff = last.maxWeight - first.maxWeight;
        loadProgressions.push({
          exerciseId: exId,
          exerciseName: info.name,
          firstWeight: first.maxWeight,
          lastWeight: last.maxWeight,
          diff,
          sessionsCount: info.points.length
        });
      }
    }
    loadProgressions.sort((a, b) => b.diff - a.diff);

    const prs = Object.values(prMap).sort((a, b) => b.maxWeight - a.maxWeight);
    const start7d = shiftDateKey(todayKey, -6);
    const weeklyWorkouts = sessions.filter((s) => getLocalDateKey(s.date) >= start7d).length;

    return {
      totalSessions,
      weeklyWorkouts,
      totalVolume,
      totalSets,
      dailySeries,
      muscleVolume,
      prs,
      exerciseHistory,
      loadProgressions
    };
  }

  // Constrói buckets temporais (diário, semanal ou mensal) conforme o tamanho do período
  function buildTimeBuckets(startKey, endKey) {
    const startDt = parseLocalDateKey(startKey);
    const endDt = parseLocalDateKey(endKey);
    const totalDays = Math.max(1, Math.round((endDt - startDt) / 86400000) + 1);

    const buckets = [];
    if (totalDays <= 14) {
      for (let i = 0; i < totalDays; i++) {
        const dk = shiftDateKey(startKey, i);
        buckets.push({
          startKey: dk,
          endKey: dk,
          label: formatDateBR(dk, false),
          granularity: 'dia'
        });
      }
    } else if (totalDays <= 120) {
      let cur = startKey;
      while (cur <= endKey) {
        const nextEnd = shiftDateKey(cur, 6);
        const boundedEnd = nextEnd <= endKey ? nextEnd : endKey;
        buckets.push({
          startKey: cur,
          endKey: boundedEnd,
          label: formatDateBR(cur, false),
          granularity: 'semana'
        });
        cur = shiftDateKey(boundedEnd, 1);
      }
    } else {
      let y = startDt.getFullYear();
      let m = startDt.getMonth();
      const endY = endDt.getFullYear();
      const endM = endDt.getMonth();
      while (y < endY || (y === endY && m <= endM)) {
        const mStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
        const lastDay = new Date(y, m + 1, 0).getDate();
        const mEnd = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        const dtLabel = new Date(y, m, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
        buckets.push({
          startKey: mStart < startKey ? startKey : mStart,
          endKey: mEnd > endKey ? endKey : mEnd,
          label: `${dtLabel}/${String(y).slice(2)}`,
          granularity: 'mês'
        });
        m += 1;
        if (m > 11) {
          m = 0;
          y += 1;
        }
      }
    }
    return { totalDays, buckets };
  }

  async function computeGeneralReportData(periodKey, customStart, customEnd) {
    const bounds = resolvePeriodBounds(periodKey, customStart, customEnd);
    const todayKey = getLocalDateKey();
    const startKey = bounds.startKey || shiftDateKey(todayKey, -29);
    const endKey = bounds.endKey || todayKey;
    const { totalDays, buckets } = buildTimeBuckets(startKey, endKey);

    const [
      rawWeights,
      rawMeasureTypes,
      rawMeasurements,
      rawSessions,
      rawMealLogs,
      rawHydrationLogs,
      hydrationGoalMl
    ] = await Promise.all([
      getAll('body_weights'),
      getAll('body_measurement_types'),
      getAll('body_measurements'),
      getAll('sessions'),
      getAll('meal_logs'),
      getAll('hydration_logs'),
      getSetting('hydration_goal_ml', 2500)
    ]);

    // 1. EVOLUÇÃO DO PESO NO PERÍODO
    const weightsAsc = sortChronologicalAsc(
      rawWeights.filter((w) => w.date >= startKey && w.date <= endKey)
    );
    const weightFirst = weightsAsc.length > 0 ? Number(weightsAsc[0].weightKg) : null;
    const weightLast = weightsAsc.length > 0 ? Number(weightsAsc[weightsAsc.length - 1].weightKg) : null;
    const weightDelta = weightsAsc.length >= 2 ? weightLast - weightFirst : null;
    const weightAvg = weightsAsc.length > 0
      ? weightsAsc.reduce((acc, w) => acc + Number(w.weightKg), 0) / weightsAsc.length
      : null;
    const weightPoints = weightsAsc.map((w) => ({
      dateLabel: formatDateBR(w.date, false),
      value: Number(w.weightKg)
    }));

    // 2. EVOLUÇÃO DAS MEDIDAS CORPORAIS NO PERÍODO
    const typesSorted = [...rawMeasureTypes].sort((a, b) => (a.order || 99) - (b.order || 99));
    const measurementsInPeriod = rawMeasurements.filter((m) => m.date >= startKey && m.date <= endKey);
    const measurementsByType = {};

    for (const mt of typesSorted) {
      const recs = sortChronologicalAsc(measurementsInPeriod.filter((m) => m.typeId === mt.id));
      const firstVal = recs.length > 0 ? Number(recs[0].value) : null;
      const lastVal = recs.length > 0 ? Number(recs[recs.length - 1].value) : null;
      const delta = recs.length >= 2 ? lastVal - firstVal : null;
      measurementsByType[mt.id] = {
        typeId: mt.id,
        typeName: mt.name,
        unit: recs.length > 0 ? (recs[recs.length - 1].unit || mt.unit || 'cm') : (mt.unit || 'cm'),
        count: recs.length,
        firstVal,
        lastVal,
        delta,
        points: recs.map((r) => ({
          dateLabel: formatDateBR(r.date, false),
          value: Number(r.value)
        }))
      };
    }

    // 3. TREINOS: FREQUÊNCIA, VOLUME & PROGRESSÃO DE CARGAS NO PERÍODO
    const sessionsInPeriod = [...rawSessions]
      .filter((s) => {
        const dk = getLocalDateKey(s.date);
        return dk >= startKey && dk <= endKey;
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    const sessionsCount = sessionsInPeriod.length;
    const weeksFactor = Math.max(1, totalDays / 7);
    const weeklyFreqAvg = sessionsCount / weeksFactor;
    const totalVolume = sessionsInPeriod.reduce((acc, s) => acc + (Number(s.totalVolume) || 0), 0);
    const avgVolumePerSession = sessionsCount > 0 ? totalVolume / sessionsCount : 0;

    const muscleVolume = {};
    const prMap = {};
    const exerciseHistory = {};

    for (const s of sessionsInPeriod) {
      const dateLabel = formatDateBR(getLocalDateKey(s.date), false);
      for (const item of s.items || []) {
        const mg = item.muscleGroup || 'Geral';
        let sessionMaxW = 0;
        let sessionBest1RM = 0;

        for (const set of item.sets || []) {
          const w = Number(set.weight) || 0;
          const r = Number(set.reps) || 0;
          muscleVolume[mg] = (muscleVolume[mg] || 0) + w * r;

          const est1RM = Math.round(w * (1 + r / 30));
          if (w > sessionMaxW) sessionMaxW = w;
          if (est1RM > sessionBest1RM) sessionBest1RM = est1RM;

          if (!prMap[item.exerciseId] || w > prMap[item.exerciseId].maxWeight) {
            prMap[item.exerciseId] = {
              exerciseId: item.exerciseId,
              exerciseName: item.exerciseName,
              muscleGroup: mg,
              maxWeight: w,
              reps: r,
              est1RM
            };
          }
        }

        if (sessionMaxW > 0) {
          exerciseHistory[item.exerciseId] = exerciseHistory[item.exerciseId] || {
            name: item.exerciseName,
            points: []
          };
          exerciseHistory[item.exerciseId].points.push({
            dateLabel,
            maxWeight: sessionMaxW,
            est1RM: sessionBest1RM
          });
        }
      }
    }

    const prs = Object.values(prMap).sort((a, b) => b.maxWeight - a.maxWeight);

    const freqSeries = buckets.map((b) => {
      const count = sessionsInPeriod.filter((s) => {
        const dk = getLocalDateKey(s.date);
        return dk >= b.startKey && dk <= b.endKey;
      }).length;
      return { label: b.label, value: count, hasData: count > 0 };
    });

    const volumeSeries = buckets.map((b) => {
      const vol = sessionsInPeriod
        .filter((s) => {
          const dk = getLocalDateKey(s.date);
          return dk >= b.startKey && dk <= b.endKey;
        })
        .reduce((acc, s) => acc + (Number(s.totalVolume) || 0), 0);
      return { label: b.label, value: vol, hasData: vol > 0 };
    });

    // 4. CONSISTÊNCIA ALIMENTAR NO PERÍODO (APENAS DIAS COM REGISTROS REAIS)
    const loggedDatesSet = new Set(
      rawMealLogs
        .filter((l) => l.date >= startKey && l.date <= endKey)
        .map((l) => l.date)
    );
    if (todayKey >= startKey && todayKey <= endKey) {
      const todayMeals = await getDayMeals(todayKey);
      if (todayMeals.length > 0) loggedDatesSet.add(todayKey);
    }

    const sortedNutritionDates = Array.from(loggedDatesSet).sort();
    const dailyNutritionMap = {};
    let allPeriodMeals = [];
    let nutritionKcalTotal = 0;
    let nutritionProteinTotal = 0;

    for (const dk of sortedNutritionDates) {
      const meals = dk === todayKey
        ? await getDayMeals(todayKey)
        : rawMealLogs.filter((l) => l.date === dk);
      const sum = summarizeMealsList(meals);
      if (sum.plannedCount > 0) {
        dailyNutritionMap[dk] = sum;
        allPeriodMeals = allPeriodMeals.concat(meals);
        if (window.Atlas.nutrition && window.Atlas.nutrition.dayNutritionTotals) {
          const t = window.Atlas.nutrition.dayNutritionTotals(meals).actual;
          nutritionKcalTotal += t.kcal;
          nutritionProteinTotal += t.protein;
        }
      }
    }

    const nutritionSummary = summarizeMealsList(allPeriodMeals);
    const nutritionDaysEvaluated = Object.keys(dailyNutritionMap).length;

    const nutritionSeries = buckets.map((b) => {
      const matchingDays = Object.entries(dailyNutritionMap)
        .filter(([dk]) => dk >= b.startKey && dk <= b.endKey)
        .map(([, s]) => s.consistencyPct);
      if (matchingDays.length === 0) {
        return { label: b.label, value: 0, hasData: false };
      }
      const avgPct = Math.round(matchingDays.reduce((a, c) => a + c, 0) / matchingDays.length);
      return { label: b.label, value: avgPct, hasData: true };
    });

    // 5. CUMPRIMENTO DAS METAS DE HIDRATAÇÃO NO PERÍODO
    const safeGoalMl = Math.max(250, Number(hydrationGoalMl) || 2500);
    const hydInPeriod = rawHydrationLogs.filter((h) => h.date >= startKey && h.date <= endKey);
    const hydByDate = {};
    for (const h of hydInPeriod) {
      hydByDate[h.date] = (hydByDate[h.date] || 0) + (Number(h.amountMl) || 0);
    }
    const hydDaysRecorded = Object.keys(hydByDate).length;
    const hydDaysMet = Object.values(hydByDate).filter((ml) => ml >= safeGoalMl).length;
    const hydTotalMl = Object.values(hydByDate).reduce((a, b) => a + b, 0);
    // Denominador = dias decorridos do período (dia sem registro conta como
    // não cumprido), igual à aba Hidratação. Antes 1 dia bom = 100%.
    const elapsedEndKey = endKey < todayKey ? endKey : todayKey;
    const hydElapsedDays = Math.max(1, Math.round((parseLocalDateKey(elapsedEndKey) - parseLocalDateKey(startKey)) / 86400000) + 1);
    const hydAvgRecordedDayMl = Math.round(hydTotalMl / hydElapsedDays);
    const hydGoalCompliancePct = Math.round((hydDaysMet / hydElapsedDays) * 100);

    const hydrationSeries = buckets.map((b) => {
      const vals = Object.entries(hydByDate)
        .filter(([dk]) => dk >= b.startKey && dk <= b.endKey)
        .map(([, ml]) => ml);
      if (vals.length === 0) {
        return { label: b.label, value: 0, hasData: false };
      }
      const avgMl = Math.round(vals.reduce((a, c) => a + c, 0) / vals.length);
      return { label: b.label, value: avgMl, hasData: true };
    });

    return {
      bounds,
      totalDays,
      granularity: buckets[0] ? buckets[0].granularity : 'dia',
      weight: {
        count: weightsAsc.length,
        first: weightFirst,
        last: weightLast,
        delta: weightDelta,
        avg: weightAvg,
        points: weightPoints
      },
      measurements: {
        types: typesSorted,
        byType: measurementsByType,
        totalRecords: measurementsInPeriod.length
      },
      training: {
        sessionsCount,
        weeklyFreqAvg,
        totalVolume,
        avgVolumePerSession,
        freqSeries,
        volumeSeries,
        muscleVolume,
        prs,
        exerciseHistory
      },
      nutrition: {
        daysEvaluated: nutritionDaysEvaluated,
        summary: nutritionSummary,
        series: nutritionSeries,
        avgKcal: nutritionDaysEvaluated > 0 ? Math.round(nutritionKcalTotal / nutritionDaysEvaluated) : 0,
        avgProtein: nutritionDaysEvaluated > 0 ? Math.round(nutritionProteinTotal / nutritionDaysEvaluated) : 0
      },
      hydration: {
        goalMl: safeGoalMl,
        daysRecorded: hydDaysRecorded,
        daysMet: hydDaysMet,
        totalMl: hydTotalMl,
        avgDailyMl: hydAvgRecordedDayMl,
        compliancePct: hydGoalCompliancePct,
        series: hydrationSeries
      }
    };
  }

  async function renderAnalyticsView(container) {
    let selectedPeriod = '30d';
    let customStart = shiftDateKey(getLocalDateKey(), -29);
    let customEnd = getLocalDateKey();
    let selectedMeasureId = '';
    let selectedExerciseId = '';

    const PERIOD_OPTIONS = [
      { id: '7d', label: '7 dias' },
      { id: '30d', label: '30 dias' },
      { id: '90d', label: '90 dias' },
      { id: '6m', label: '6 meses' },
      { id: '1y', label: '1 ano' },
      { id: 'custom', label: 'Personalizado' }
    ];

    async function render() {
      const report = await computeGeneralReportData(selectedPeriod, customStart, customEnd);

      // Seleciona medida padrão (prioriza alguma que tenha registros no período, se houver)
      const typesWithData = report.measurements.types.filter((t) => report.measurements.byType[t.id]?.count > 0);
      if (!selectedMeasureId || !report.measurements.byType[selectedMeasureId]) {
        selectedMeasureId = typesWithData.length > 0
          ? typesWithData[0].id
          : (report.measurements.types[0] ? report.measurements.types[0].id : '');
      }
      const activeMeasure = report.measurements.byType[selectedMeasureId] || null;

      // Seleciona exercício com histórico no período
      const trackedExIds = Object.keys(report.training.exerciseHistory);
      if (!selectedExerciseId || !report.training.exerciseHistory[selectedExerciseId]) {
        selectedExerciseId = trackedExIds[0] || '';
      }
      const activeEx = selectedExerciseId ? report.training.exerciseHistory[selectedExerciseId] : null;
      const activeExDelta = activeEx && activeEx.points.length >= 2
        ? activeEx.points[activeEx.points.length - 1].maxWeight - activeEx.points[0].maxWeight
        : null;

      container.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:8px;">
            <div>
              <h2 class="card-title">Relatórios Gerais</h2>
              <p class="card-subtitle">${escapeHtml(report.bounds.label)} (${report.totalDays} ${report.totalDays === 1 ? 'dia' : 'dias'})</p>
            </div>
            <span class="badge">Por ${report.granularity}</span>
          </div>

          <div class="chips-row">
            ${PERIOD_OPTIONS.map((p) => `
              <button type="button" class="chip-btn ${selectedPeriod === p.id ? 'active' : ''}" data-rep-period="${p.id}">${p.label}</button>
            `).join('')}
          </div>

          ${selectedPeriod === 'custom' ? `
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px;">
              <div>
                <label class="form-label">Data Inicial</label>
                <input type="date" id="rep-custom-start" class="input" value="${customStart}" />
              </div>
              <div>
                <label class="form-label">Data Final</label>
                <input type="date" id="rep-custom-end" class="input" value="${customEnd}" />
              </div>
            </div>
          ` : ''}
        </div>

        <!-- 1. EVOLUÇÃO DO PESO -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">1. Evolução do Peso</h3>
              <p class="card-subtitle">${report.weight.count} ${report.weight.count === 1 ? 'pesagem' : 'pesagens'} no período</p>
            </div>
            ${report.weight.delta !== null
              ? `<span class="badge">${report.weight.delta > 0 ? '+' : ''}${formatDecimal(report.weight.delta, 2)} kg</span>`
              : ''}
          </div>

          ${report.weight.count > 0 ? `
            <div class="kpi-grid" style="margin-bottom:10px;">
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${formatDecimal(report.weight.last, 2)} kg</span>
                <span class="kpi-label">Mais Recente</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${formatDecimal(report.weight.avg, 2)} kg</span>
                <span class="kpi-label">Média Período</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value" style="font-size:1rem;">
                  ${report.weight.delta !== null
                    ? `${report.weight.delta > 0 ? '+' : ''}${formatDecimal(report.weight.delta, 2)} kg`
                    : '1 reg.'}
                </span>
                <span class="kpi-label">Variação</span>
              </div>
            </div>
          ` : ''}

          ${renderTimelineLineChartSVG({
            title: 'Peso Corporal no Período',
            unit: 'kg',
            points: report.weight.points,
            decimals: 1,
            emptyText: 'Nenhum registro de peso neste período.',
            singlePointHint: 'Apenas 1 pesagem neste período. Adicione mais registros para traçar a curva.'
          })}
        </div>

        <!-- 2. EVOLUÇÃO DAS MEDIDAS CORPORAIS -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">2. Evolução das Medidas Corporais</h3>
              <p class="card-subtitle">${report.measurements.totalRecords} registros de medidas no período</p>
            </div>
          </div>

          ${report.measurements.types.length > 0 ? `
            <div class="form-group">
              <select id="rep-measure-select" class="select">
                ${report.measurements.types.map((mt) => {
                  const info = report.measurements.byType[mt.id];
                  return `<option value="${mt.id}" ${mt.id === selectedMeasureId ? 'selected' : ''}>${escapeHtml(mt.name)} (${info ? info.count : 0} reg. no período)</option>`;
                }).join('')}
              </select>
            </div>

            ${activeMeasure && activeMeasure.count > 0 ? `
              <div class="kpi-grid" style="margin-bottom:10px;">
                <div class="glass-surface kpi-box">
                  <span class="kpi-value">${formatDecimal(activeMeasure.firstVal, 1)} ${escapeHtml(activeMeasure.unit)}</span>
                  <span class="kpi-label">Inicial</span>
                </div>
                <div class="glass-surface kpi-box">
                  <span class="kpi-value">${formatDecimal(activeMeasure.lastVal, 1)} ${escapeHtml(activeMeasure.unit)}</span>
                  <span class="kpi-label">Final</span>
                </div>
                <div class="glass-surface kpi-box">
                  <span class="kpi-value" style="font-size:1rem;">
                    ${activeMeasure.delta !== null
                      ? `${activeMeasure.delta > 0 ? '+' : ''}${formatDecimal(activeMeasure.delta, 1)} ${escapeHtml(activeMeasure.unit)}`
                      : '1 reg.'}
                  </span>
                  <span class="kpi-label">Variação</span>
                </div>
              </div>
            ` : ''}

            ${activeMeasure ? renderTimelineLineChartSVG({
              title: activeMeasure.typeName,
              unit: activeMeasure.unit,
              points: activeMeasure.points,
              decimals: 1,
              emptyText: `Nenhum registro de ${activeMeasure.typeName} neste período.`,
              singlePointHint: `Apenas 1 medição de ${activeMeasure.typeName} neste período.`
            }) : ''}
          ` : `<p class="card-subtitle">Nenhuma medida cadastrada.</p>`}
        </div>

        <!-- 3. PROGRESSÃO DE CARGAS NOS EXERCÍCIOS -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">3. Progressão de Cargas nos Exercícios</h3>
              <p class="card-subtitle">Carga máxima por sessão no período (kg)</p>
            </div>
            ${activeExDelta !== null
              ? `<span class="badge">${activeExDelta > 0 ? '+' : ''}${formatDecimal(activeExDelta, 1)} kg</span>`
              : ''}
          </div>

          ${trackedExIds.length === 0 ? `
            <div style="padding:14px; border-radius:12px; background:var(--bg-input); text-align:center;">
              <p class="card-subtitle">Nenhum treino concluído com cargas registradas neste período.</p>
            </div>
          ` : `
            <div class="form-group">
              <select id="rep-ex-select" class="select">
                ${trackedExIds.map((id) => `
                  <option value="${id}" ${id === selectedExerciseId ? 'selected' : ''}>${escapeHtml(report.training.exerciseHistory[id].name)}</option>
                `).join('')}
              </select>
            </div>
            <div id="rep-ex-chart">
              ${renderExerciseProgressSVG(activeEx ? activeEx.points : [])}
            </div>
          `}
        </div>

        <!-- 4. FREQUÊNCIA & 5. VOLUME DE TREINAMENTO -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">4 & 5. Frequência e Volume de Treino</h3>
              <p class="card-subtitle">Sessões concluídas e tonelagem acumulada</p>
            </div>
          </div>

          <div class="kpi-grid" style="margin-bottom:12px;">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${report.training.sessionsCount}</span>
              <span class="kpi-label">Sessões</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${formatDecimal(report.training.weeklyFreqAvg, 1)}×</span>
              <span class="kpi-label">Treinos / sem.</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${(report.training.totalVolume / 1000).toFixed(1)}t</span>
              <span class="kpi-label">Volume Total</span>
            </div>
          </div>

          ${renderPeriodBarsChartSVG({
            title: `Frequência de Treinos (por ${report.granularity})`,
            unit: 'sessões',
            series: report.training.freqSeries,
            decimals: 0,
            emptyText: 'Nenhuma sessão de treino registrada neste período.'
          })}

          <div style="margin-top:12px;">
            ${renderPeriodBarsChartSVG({
              title: `Volume Levantado (por ${report.granularity})`,
              unit: 'kg',
              series: report.training.volumeSeries,
              decimals: 0,
              emptyText: 'Sem volume registrado neste período.'
            })}
          </div>

          ${Object.keys(report.training.muscleVolume).length > 0 ? `
            <div style="margin-top:14px;">
              <span class="form-label" style="display:block; margin-bottom:8px;">Volume por Grupo Muscular no Período</span>
              ${renderMuscleBarsSVG(report.training.muscleVolume)}
            </div>
          ` : ''}
        </div>

        <!-- 6. CONSISTÊNCIA ALIMENTAR -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">6. Consistência Alimentar</h3>
              <p class="card-subtitle">Baseada em ${report.nutrition.daysEvaluated} ${report.nutrition.daysEvaluated === 1 ? 'dia com registro' : 'dias com registros'} no período</p>
            </div>
            ${report.nutrition.daysEvaluated > 0
              ? `<span class="badge">${report.nutrition.summary.consistencyPct}%</span>`
              : ''}
          </div>

          ${report.nutrition.daysEvaluated === 0 ? `
            <div style="padding:14px; border-radius:12px; background:var(--bg-input); text-align:center;">
              <p class="card-subtitle">Nenhuma refeição planejada ou registrada neste período.</p>
            </div>
          ` : `
            <div class="kpi-grid" style="margin-bottom:12px;">
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.nutrition.summary.consistencyPct}%</span>
                <span class="kpi-label">Consistência</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.nutrition.summary.completed + report.nutrition.summary.substituted}</span>
                <span class="kpi-label">Conformes/Subst.</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.nutrition.summary.plannedCount}</span>
                <span class="kpi-label">Planejadas</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.nutrition.avgKcal ? report.nutrition.avgKcal.toLocaleString('pt-BR') : '—'}</span>
                <span class="kpi-label">Kcal/dia (registrados)</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.nutrition.avgProtein || '—'}${report.nutrition.avgProtein ? ' g' : ''}</span>
                <span class="kpi-label">Proteína/dia</span>
              </div>
            </div>

            ${renderPeriodBarsChartSVG({
              title: `Consistência Alimentar Média (por ${report.granularity})`,
              unit: '%',
              series: report.nutrition.series,
              decimals: 0,
              colorMode: 'consistency',
              emptyText: 'Sem dados alimentares para exibir no período.'
            })}
          `}
        </div>

        <!-- 7. CUMPRIMENTO DAS METAS DE HIDRATAÇÃO -->
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h3 class="card-title">7. Cumprimento das Metas de Hidratação</h3>
              <p class="card-subtitle">Meta diária atual: ${report.hydration.goalMl.toLocaleString('pt-BR')} ml • dias sem registro contam como não cumpridos</p>
            </div>
            ${report.hydration.daysRecorded > 0
              ? `<span class="badge">${report.hydration.daysMet}/${report.hydration.daysRecorded} dias</span>`
              : ''}
          </div>

          ${report.hydration.daysRecorded === 0 ? `
            <div style="padding:14px; border-radius:12px; background:var(--bg-input); text-align:center;">
              <p class="card-subtitle">Nenhum consumo de água registrado neste período.</p>
            </div>
          ` : `
            <div class="kpi-grid" style="margin-bottom:12px;">
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.hydration.compliancePct}%</span>
                <span class="kpi-label">Dias na Meta</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${report.hydration.avgDailyMl}</span>
                <span class="kpi-label">Média ml/dia</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${(report.hydration.totalMl / 1000).toFixed(1)}L</span>
                <span class="kpi-label">Total Período</span>
              </div>
            </div>

            ${renderPeriodBarsChartSVG({
              title: `Consumo Médio de Água (por ${report.granularity})`,
              unit: 'ml/dia',
              series: report.hydration.series,
              goalValue: report.hydration.goalMl,
              decimals: 0,
              colorMode: 'goal',
              emptyText: 'Sem registros de hidratação no período.'
            })}
          `}
        </div>

        <!-- RECORDES PESSOAIS NO PERÍODO -->
        ${report.training.prs.length > 0 ? `
          <div class="glass-surface card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Recordes Pessoais no Período (PRs)</h3>
                <p class="card-subtitle">Maiores cargas levantadas no intervalo selecionado</p>
              </div>
            </div>
            <div class="list-stack">
              ${report.training.prs.slice(0, 8).map((pr) => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border-radius:10px; background:var(--bg-input);">
                  <div>
                    <div style="font-size:0.84rem; font-weight:700;">${escapeHtml(pr.exerciseName)}</div>
                    <div style="font-size:0.72rem; color:var(--text-secondary);">${escapeHtml(pr.muscleGroup)} • 1RM est: ${pr.est1RM} kg</div>
                  </div>
                  <span class="badge">${pr.maxWeight} kg × ${pr.reps}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      `;

      container.querySelectorAll('[data-rep-period]').forEach((btn) => {
        btn.onclick = () => {
          selectedPeriod = btn.dataset.repPeriod;
          render();
        };
      });

      const csInp = container.querySelector('#rep-custom-start');
      const ceInp = container.querySelector('#rep-custom-end');
      if (csInp) {
        csInp.onchange = () => {
          customStart = csInp.value || customStart;
          render();
        };
      }
      if (ceInp) {
        ceInp.onchange = () => {
          customEnd = ceInp.value || customEnd;
          render();
        };
      }

      const measSel = container.querySelector('#rep-measure-select');
      if (measSel) {
        measSel.onchange = () => {
          selectedMeasureId = measSel.value;
          render();
        };
      }

      const exSel = container.querySelector('#rep-ex-select');
      if (exSel) {
        exSel.onchange = () => {
          selectedExerciseId = exSel.value;
          render();
        };
      }
    }

    await render();
  }

  window.Atlas.analytics = {
    computeAnalyticsData,
    computeGeneralReportData,
    renderAnalyticsView
  };
})();
