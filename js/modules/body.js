(function () {
  window.Atlas = window.Atlas || {};
  const {
    getAll,
    getById,
    putItem,
    deleteItem,
    getLocalDateKey,
    getLocalTimeStr,
    parseLocalDateKey,
    shiftDateKey,
    formatDateBR
  } = window.Atlas.db;
  const { renderTimelineLineChartSVG } = window.Atlas.charts;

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

  function formatDeltaBadge(delta, unit, digits) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) {
      return `<span class="badge badge-muted">—</span>`;
    }
    const d = digits === undefined ? 1 : digits;
    const rounded = Number(delta.toFixed(d));
    if (rounded === 0) {
      return `<span class="badge badge-muted">0,0 ${escapeHtml(unit)}</span>`;
    }
    const sign = rounded > 0 ? '+' : '';
    const cls = rounded > 0 ? 'badge' : 'badge-success';
    return `<span class="badge ${cls}">${sign}${formatDecimal(rounded, d)} ${escapeHtml(unit)}</span>`;
  }

  function sortChronologicalAsc(records) {
    return [...records].sort((a, b) => {
      const ka = `${a.date || ''}T${a.time || '00:00'}`;
      const kb = `${b.date || ''}T${b.time || '00:00'}`;
      if (ka !== kb) return ka.localeCompare(kb);
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }

  function sortChronologicalDesc(records) {
    return sortChronologicalAsc(records).reverse();
  }

  function resolvePeriodBounds(periodKey, customStart, customEnd) {
    const todayKey = getLocalDateKey();
    if (periodKey === 'all') {
      return { startKey: null, endKey: todayKey, daysCount: null, label: 'Todo o histórico' };
    }
    if (periodKey === 'custom') {
      const s = customStart || shiftDateKey(todayKey, -29);
      const e = customEnd || todayKey;
      const start = s <= e ? s : e;
      const end = s <= e ? e : s;
      const diffDays = Math.max(1, Math.round((parseLocalDateKey(end) - parseLocalDateKey(start)) / 86400000) + 1);
      return {
        startKey: start,
        endKey: end,
        daysCount: diffDays,
        label: `${formatDateBR(start, true)} a ${formatDateBR(end, true)}`
      };
    }
    const mapDays = {
      '7d': { days: 7, label: 'Últimos 7 dias' },
      '30d': { days: 30, label: 'Últimos 30 dias' },
      '90d': { days: 90, label: 'Últimos 90 dias' },
      '6m': { days: 180, label: 'Últimos 6 meses' },
      '1y': { days: 365, label: 'Último ano' }
    };
    const cfg = mapDays[periodKey] || mapDays['30d'];
    const startKey = shiftDateKey(todayKey, -(cfg.days - 1));
    return {
      startKey,
      endKey: todayKey,
      daysCount: cfg.days,
      label: cfg.label
    };
  }

  // Processa imagem localmente gerando miniatura leve para galeria e versão otimizada para visualização
  function processProgressImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('Selecione um arquivo de imagem válido.'));
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Formato de imagem não suportado pelo navegador.'));
        img.onload = async () => {
          try {
            const origW = img.naturalWidth || img.width || 800;
            const origH = img.naturalHeight || img.height || 800;

            const renderResized = (maxDim, quality) => new Promise((resCanvas) => {
              const scale = Math.min(1, maxDim / Math.max(origW, origH));
              const w = Math.max(1, Math.round(origW * scale));
              const h = Math.max(1, Math.round(origH * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);

              if (canvas.toBlob) {
                canvas.toBlob((blob) => {
                  if (blob) {
                    resCanvas({ blob, dataUrl: null, width: w, height: h });
                  } else {
                    const dataUrl = canvas.toDataURL('image/jpeg', quality);
                    resCanvas({ blob: null, dataUrl, width: w, height: h });
                  }
                }, 'image/jpeg', quality);
              } else {
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                resCanvas({ blob: null, dataUrl, width: w, height: h });
              }
            });

            const [fullRes, thumbRes] = await Promise.all([
              renderResized(1280, 0.84),
              renderResized(260, 0.72)
            ]);

            const sizeBytes = fullRes.blob
              ? fullRes.blob.size + (thumbRes.blob ? thumbRes.blob.size : 0)
              : Math.round(((fullRes.dataUrl || '').length + (thumbRes.dataUrl || '').length) * 0.75);

            resolve({
              imageBlob: fullRes.blob,
              imageDataUrl: fullRes.dataUrl,
              thumbBlob: thumbRes.blob,
              thumbDataUrl: thumbRes.dataUrl,
              width: fullRes.width,
              height: fullRes.height,
              sizeBytes
            });
          } catch (err) {
            reject(err);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function createMediaUrl(record, preferThumb, urlRegistry) {
    if (!record) return '';
    if (preferThumb) {
      if (record.thumbBlob instanceof Blob) {
        const u = URL.createObjectURL(record.thumbBlob);
        if (urlRegistry) urlRegistry.push(u);
        return u;
      }
      if (record.thumbDataUrl) return record.thumbDataUrl;
    }
    if (record.imageBlob instanceof Blob) {
      const u = URL.createObjectURL(record.imageBlob);
      if (urlRegistry) urlRegistry.push(u);
      return u;
    }
    return record.imageDataUrl || record.thumbDataUrl || '';
  }

  function revokeUrlRegistry(urlRegistry) {
    if (!Array.isArray(urlRegistry)) return;
    while (urlRegistry.length > 0) {
      const u = urlRegistry.pop();
      try { URL.revokeObjectURL(u); } catch (_) {}
    }
  }

  // Resumo para o Painel Inicial (exclui Blobs para leveza)
  async function computeBodyDashboardSummary() {
    const [rawWeights, rawMeasurements, rawTypes] = await Promise.all([
      getAll('body_weights'),
      getAll('body_measurements'),
      getAll('body_measurement_types')
    ]);

    const weightsAsc = sortChronologicalAsc(rawWeights);
    const latestWeight = weightsAsc.length > 0 ? weightsAsc[weightsAsc.length - 1] : null;
    const prevWeight = weightsAsc.length > 1 ? weightsAsc[weightsAsc.length - 2] : null;
    const weightDeltaPrev = latestWeight && prevWeight
      ? Number(latestWeight.weightKg) - Number(prevWeight.weightKg)
      : null;

    const typesSorted = [...rawTypes].sort((a, b) => (a.order || 99) - (b.order || 99));
    const latestMeasurements = [];
    for (const mt of typesSorted) {
      const recs = sortChronologicalAsc(rawMeasurements.filter((m) => m.typeId === mt.id));
      if (recs.length > 0) {
        const last = recs[recs.length - 1];
        const prev = recs.length > 1 ? recs[recs.length - 2] : null;
        latestMeasurements.push({
          typeId: mt.id,
          typeName: mt.name,
          unit: last.unit || mt.unit || 'cm',
          value: Number(last.value),
          date: last.date,
          time: last.time || '',
          deltaPrev: prev ? Number(last.value) - Number(prev.value) : null
        });
      }
    }

    // Ordena pelas registradas mais recentemente
    latestMeasurements.sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));

    return {
      totalWeights: weightsAsc.length,
      latestWeight,
      weightDeltaPrev,
      latestMeasurements: latestMeasurements.slice(0, 4),
      totalMeasurementRecords: rawMeasurements.length
    };
  }

  async function renderBodyView(container, { showToast }) {
    let activeTab = 'weight';
    let weightPeriod = '30d';
    let customStart = shiftDateKey(getLocalDateKey(), -29);
    let customEnd = getLocalDateKey();
    let selectedMeasureTypeId = '';
    let photoGalleryLimit = 12;
    const activeObjectUrls = [];

    function cleanupUrls() {
      revokeUrlRegistry(activeObjectUrls);
    }

    async function render() {
      cleanupUrls();

      container.innerHTML = `
        <div class="sub-tabs" role="tablist">
          <button type="button" class="sub-tab ${activeTab === 'weight' ? 'active' : ''}" data-body-tab="weight">Peso</button>
          <button type="button" class="sub-tab ${activeTab === 'measurements' ? 'active' : ''}" data-body-tab="measurements">Medidas</button>
          <button type="button" class="sub-tab ${activeTab === 'photos' ? 'active' : ''}" data-body-tab="photos">Fotos</button>
        </div>
        <div id="body-tab-body" class="list-stack"></div>
      `;

      container.querySelectorAll('[data-body-tab]').forEach((btn) => {
        btn.onclick = () => {
          activeTab = btn.dataset.bodyTab;
          render();
        };
      });

      const tabBody = container.querySelector('#body-tab-body');
      if (activeTab === 'weight') {
        await renderWeightTab(tabBody);
      } else if (activeTab === 'measurements') {
        await renderMeasurementsTab(tabBody);
      } else {
        await renderPhotosTab(tabBody);
      }
    }

    // =========================================================================
    // 1. ACOMPANHAMENTO DE PESO
    // =========================================================================
    async function renderWeightTab(body) {
      const allWeights = await getAll('body_weights');
      const asc = sortChronologicalAsc(allWeights);
      const desc = [...asc].reverse();

      const latest = asc.length > 0 ? asc[asc.length - 1] : null;
      const prevGlobal = asc.length > 1 ? asc[asc.length - 2] : null;
      const deltaFromPrev = latest && prevGlobal
        ? Number(latest.weightKg) - Number(prevGlobal.weightKg)
        : null;

      const bounds = resolvePeriodBounds(weightPeriod, customStart, customEnd);
      const inPeriodAsc = asc.filter((w) => {
        if (bounds.startKey && w.date < bounds.startKey) return false;
        if (bounds.endKey && w.date > bounds.endKey) return false;
        return true;
      });

      const periodFirst = inPeriodAsc.length > 0 ? inPeriodAsc[0] : null;
      const periodLast = inPeriodAsc.length > 0 ? inPeriodAsc[inPeriodAsc.length - 1] : null;
      const deltaFromPeriodStart = inPeriodAsc.length >= 2
        ? Number(periodLast.weightKg) - Number(periodFirst.weightKg)
        : null;

      // Comparação entre o período selecionado e o período anterior equivalente
      let periodComparisonHtml = '';
      if (bounds.daysCount && bounds.startKey) {
        const prevEndKey = shiftDateKey(bounds.startKey, -1);
        const prevStartKey = shiftDateKey(prevEndKey, -(bounds.daysCount - 1));
        const prevPeriodRecords = asc.filter((w) => w.date >= prevStartKey && w.date <= prevEndKey);

        if (inPeriodAsc.length > 0 && prevPeriodRecords.length > 0) {
          const curAvg = inPeriodAsc.reduce((s, r) => s + Number(r.weightKg), 0) / inPeriodAsc.length;
          const prevAvg = prevPeriodRecords.reduce((s, r) => s + Number(r.weightKg), 0) / prevPeriodRecords.length;
          const diffAvg = curAvg - prevAvg;
          periodComparisonHtml = `
            <div style="padding:10px 12px; border-radius:12px; background:var(--bg-input); margin-top:10px; font-size:0.78rem;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="color:var(--text-secondary);">Comparação entre períodos (média):</span>
                ${formatDeltaBadge(diffAvg, 'kg', 1)}
              </div>
              <div style="display:flex; justify-content:space-between; color:var(--text-secondary); font-size:0.74rem;">
                <span>Atual (${inPeriodAsc.length} reg.): <strong style="color:var(--text-primary);">${formatDecimal(curAvg, 2)} kg</strong></span>
                <span>Anterior (${prevPeriodRecords.length} reg.): <strong style="color:var(--text-primary);">${formatDecimal(prevAvg, 2)} kg</strong></span>
              </div>
            </div>
          `;
        } else if (inPeriodAsc.length > 0 && prevPeriodRecords.length === 0) {
          periodComparisonHtml = `
            <div style="padding:9px 12px; border-radius:12px; background:var(--bg-input); margin-top:10px; font-size:0.75rem; color:var(--text-secondary);">
              Comparação entre períodos: sem registros entre ${formatDateBR(prevStartKey, false)} e ${formatDateBR(prevEndKey, false)} para comparar.
            </div>
          `;
        }
      }

      const chartPoints = inPeriodAsc.map((w) => ({
        dateLabel: formatDateBR(w.date, false),
        value: Number(w.weightKg)
      }));

      // Mapa de delta em relação ao registro imediatamente anterior
      const prevDeltaById = {};
      for (let i = 0; i < asc.length; i++) {
        prevDeltaById[asc[i].id] = i > 0
          ? Number(asc[i].weightKg) - Number(asc[i - 1].weightKg)
          : null;
      }

      const PERIOD_CHIPS = [
        { id: '7d', label: '7 dias' },
        { id: '30d', label: '30 dias' },
        { id: '90d', label: '90 dias' },
        { id: '6m', label: '6 meses' },
        { id: '1y', label: '1 ano' },
        { id: 'all', label: 'Tudo' },
        { id: 'custom', label: 'Personalizado' }
      ];

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Peso Corporal</h2>
              <p class="card-subtitle">${asc.length} ${asc.length === 1 ? 'registro salvo' : 'registros salvos'} no dispositivo</p>
            </div>
            <button type="button" id="btn-new-weight" class="btn btn-primary btn-sm">+ Registrar Peso</button>
          </div>

          <div class="kpi-grid">
            <div class="glass-surface kpi-box">
              <span class="kpi-value">${latest ? `${formatDecimal(latest.weightKg, 2)} kg` : '—'}</span>
              <span class="kpi-label">${latest ? `Atual (${formatDateBR(latest.date, false)})` : 'Peso Atual'}</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value" style="font-size:1rem;">
                ${deltaFromPrev !== null
                  ? `${deltaFromPrev > 0 ? '+' : ''}${formatDecimal(deltaFromPrev, 2)} kg`
                  : (latest ? '1º reg.' : '—')}
              </span>
              <span class="kpi-label">vs. Anterior</span>
            </div>
            <div class="glass-surface kpi-box">
              <span class="kpi-value" style="font-size:1rem;">
                ${deltaFromPeriodStart !== null
                  ? `${deltaFromPeriodStart > 0 ? '+' : ''}${formatDecimal(deltaFromPeriodStart, 2)} kg`
                  : '—'}
              </span>
              <span class="kpi-label">Início Período</span>
            </div>
          </div>

          ${periodComparisonHtml}
        </div>

        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:8px;">
            <div>
              <h3 class="card-title">Evolução no Período</h3>
              <p class="card-subtitle">${escapeHtml(bounds.label)}</p>
            </div>
          </div>

          <div class="chips-row" style="margin-bottom:10px;">
            ${PERIOD_CHIPS.map((p) => `
              <button type="button" class="chip-btn ${weightPeriod === p.id ? 'active' : ''}" data-w-period="${p.id}">${p.label}</button>
            `).join('')}
          </div>

          ${weightPeriod === 'custom' ? `
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
              <div>
                <label class="form-label">Data inicial</label>
                <input type="date" id="w-custom-start" class="input" value="${customStart}" />
              </div>
              <div>
                <label class="form-label">Data final</label>
                <input type="date" id="w-custom-end" class="input" value="${customEnd}" />
              </div>
            </div>
          ` : ''}

          ${renderTimelineLineChartSVG({
            title: 'Peso Corporal',
            unit: 'kg',
            points: chartPoints,
            decimals: 1,
            emptyText: asc.length === 0
              ? 'Nenhum peso registrado ainda. Clique em "+ Registrar Peso" para iniciar seu acompanhamento.'
              : 'Nenhum registro de peso neste período selecionado.',
            singlePointHint: 'Apenas 1 registro neste período. Registre outra pesagem para visualizar a curva.'
          })}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span class="form-label">Histórico Cronológico (${desc.length})</span>
        </div>

        ${desc.length === 0 ? `
          <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
            Seu histórico de peso aparecerá aqui em ordem cronológica assim que você registrar a primeira pesagem.
          </div>
        ` : `
          <div class="list-stack">
            ${desc.map((item) => {
              const delta = prevDeltaById[item.id];
              return `
                <div class="glass-surface item-row">
                  <div style="flex:1; min-width:0;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <strong style="font-size:1rem; color:var(--accent);">${formatDecimal(item.weightKg, 2)} kg</strong>
                      ${formatDeltaBadge(delta, 'kg', 1)}
                      <span class="badge badge-muted">${formatDateBR(item.date, true)} • ${escapeHtml(item.time || '--:--')}</span>
                    </div>
                    ${item.notes ? `<div style="font-size:0.76rem; color:var(--text-secondary); margin-top:4px;">${escapeHtml(item.notes)}</div>` : ''}
                  </div>
                  <div style="display:flex; gap:6px; flex-shrink:0;">
                    <button type="button" class="btn btn-secondary btn-xs" data-edit-weight="${item.id}">Editar</button>
                    <button type="button" class="btn btn-danger btn-xs" data-del-weight="${item.id}">✕</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      `;

      body.querySelector('#btn-new-weight').onclick = () =>
        openWeightModal(null, () => renderWeightTab(body), showToast);

      body.querySelectorAll('[data-w-period]').forEach((btn) => {
        btn.onclick = () => {
          weightPeriod = btn.dataset.wPeriod;
          renderWeightTab(body);
        };
      });

      const sInp = body.querySelector('#w-custom-start');
      const eInp = body.querySelector('#w-custom-end');
      if (sInp) {
        sInp.onchange = () => {
          customStart = sInp.value || customStart;
          renderWeightTab(body);
        };
      }
      if (eInp) {
        eInp.onchange = () => {
          customEnd = eInp.value || customEnd;
          renderWeightTab(body);
        };
      }

      body.querySelectorAll('[data-edit-weight]').forEach((btn) => {
        btn.onclick = () => {
          const item = allWeights.find((w) => w.id === btn.dataset.editWeight);
          if (item) openWeightModal(item, () => renderWeightTab(body), showToast);
        };
      });

      body.querySelectorAll('[data-del-weight]').forEach((btn) => {
        btn.onclick = async () => {
          await deleteItem('body_weights', btn.dataset.delWeight);
          showToast('Registro de peso excluído');
          renderWeightTab(body);
        };
      });
    }

    function openWeightModal(existing, onSaved, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      const draft = existing
        ? JSON.parse(JSON.stringify(existing))
        : {
            id: null,
            weightKg: '',
            date: getLocalDateKey(),
            time: getLocalTimeStr(),
            notes: ''
          };

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">${existing ? 'Editar Registro de Peso' : 'Registrar Peso Corporal'}</h2>
          <button type="button" id="close-weight-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Peso Corporal (kg)</label>
          <input id="inp-weight-kg" type="number" inputmode="decimal" step="0.1" min="20" max="400" class="input" placeholder="Ex: 70.5" value="${draft.weightKg}" />
        </div>

        <div style="display:grid; grid-template-columns:1fr 120px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Data</label>
            <input id="inp-weight-date" type="date" class="input" value="${escapeHtml(draft.date)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Horário</label>
            <input id="inp-weight-time" type="time" class="input" value="${escapeHtml(draft.time)}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Observações (opcional)</label>
          <input id="inp-weight-notes" class="input" placeholder="Ex: Em jejum ao acordar" value="${escapeHtml(draft.notes || '')}" />
        </div>

        <button type="button" id="btn-save-weight" class="btn btn-primary btn-block">Salvar Peso</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-weight-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelector('#btn-save-weight').onclick = async () => {
        const rawVal = String(modal.querySelector('#inp-weight-kg').value || '').replace(',', '.');
        const weightKg = Math.round((Number(rawVal) || 0) * 100) / 100;
        const date = modal.querySelector('#inp-weight-date').value || getLocalDateKey();
        const time = modal.querySelector('#inp-weight-time').value || getLocalTimeStr();
        const notes = String(modal.querySelector('#inp-weight-notes').value || '').trim();

        if (!weightKg || weightKg <= 0 || weightKg > 500) {
          toastFn('Informe um valor válido em quilogramas (kg)');
          return;
        }

        const nowIso = new Date().toISOString();
        const record = {
          id: draft.id || ('bw-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
          weightKg,
          date,
          time,
          timestamp: `${date}T${time}:00`,
          notes,
          createdAt: draft.createdAt || nowIso,
          updatedAt: nowIso
        };

        await putItem('body_weights', record);
        backdrop.classList.add('hidden');
        toastFn(existing ? 'Registro de peso atualizado!' : `Peso ${formatDecimal(weightKg, 2)} kg registrado!`);
        onSaved();
      };
    }

    // =========================================================================
    // 2. MEDIDAS CORPORAIS (PADRÃO + PERSONALIZADAS)
    // =========================================================================
    async function renderMeasurementsTab(body) {
      const [rawTypes, rawMeasurements] = await Promise.all([
        getAll('body_measurement_types'),
        getAll('body_measurements')
      ]);

      const types = [...rawTypes].sort((a, b) => (a.order || 99) - (b.order || 99));
      if (!selectedMeasureTypeId || !types.some((t) => t.id === selectedMeasureTypeId)) {
        selectedMeasureTypeId = types.length > 0 ? types[0].id : '';
      }

      const activeType = types.find((t) => t.id === selectedMeasureTypeId) || null;
      const typeRecordsAsc = activeType
        ? sortChronologicalAsc(rawMeasurements.filter((m) => m.typeId === activeType.id))
        : [];
      const typeRecordsDesc = [...typeRecordsAsc].reverse();

      const firstRec = typeRecordsAsc.length > 0 ? typeRecordsAsc[0] : null;
      const lastRec = typeRecordsAsc.length > 0 ? typeRecordsAsc[typeRecordsAsc.length - 1] : null;
      const prevRec = typeRecordsAsc.length > 1 ? typeRecordsAsc[typeRecordsAsc.length - 2] : null;

      const deltaPrev = lastRec && prevRec ? Number(lastRec.value) - Number(prevRec.value) : null;
      const deltaFirst = lastRec && firstRec && typeRecordsAsc.length >= 2
        ? Number(lastRec.value) - Number(firstRec.value)
        : null;

      const chartPoints = typeRecordsAsc.map((r) => ({
        dateLabel: formatDateBR(r.date, false),
        value: Number(r.value)
      }));

      // Mapa de deltas individuais na lista cronológica
      const recDeltaPrev = {};
      for (let i = 0; i < typeRecordsAsc.length; i++) {
        recDeltaPrev[typeRecordsAsc[i].id] = i > 0
          ? Number(typeRecordsAsc[i].value) - Number(typeRecordsAsc[i - 1].value)
          : null;
      }

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Medidas Corporais</h2>
              <p class="card-subtitle">${types.length} medidas disponíveis • ${rawMeasurements.length} registros</p>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" id="btn-new-mtype" class="btn btn-secondary btn-sm">+ Personalizada</button>
              <button type="button" id="btn-new-measurement" class="btn btn-primary btn-sm">+ Registrar</button>
            </div>
          </div>

          <div class="measure-summary-grid">
            ${types.map((mt) => {
              const recs = sortChronologicalAsc(rawMeasurements.filter((m) => m.typeId === mt.id));
              const last = recs.length > 0 ? recs[recs.length - 1] : null;
              const prev = recs.length > 1 ? recs[recs.length - 2] : null;
              const d = last && prev ? Number(last.value) - Number(prev.value) : null;
              const isSelected = mt.id === selectedMeasureTypeId;
              return `
                <button type="button" class="measure-tile ${isSelected ? 'active' : ''}" data-select-mtype="${mt.id}">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
                    <span class="measure-tile-name">${escapeHtml(mt.name)}</span>
                    ${mt.isCustom ? `<span style="font-size:0.62rem; color:var(--accent);">★</span>` : ''}
                  </div>
                  <div class="measure-tile-val">
                    ${last ? `${formatDecimal(last.value, 1)} <small>${escapeHtml(last.unit || mt.unit)}</small>` : '<span style="color:var(--text-muted); font-size:0.78rem;">Sem reg.</span>'}
                  </div>
                  <div class="measure-tile-meta">
                    ${last
                      ? `${formatDateBR(last.date, false)}${d !== null && d !== 0 ? ` • ${d > 0 ? '+' : ''}${formatDecimal(d, 1)}` : ''}`
                      : 'Toque para ver'}
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        ${activeType ? `
          <div class="glass-surface card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Evolução: ${escapeHtml(activeType.name)}</h3>
                <p class="card-subtitle">Unidade padrão: ${escapeHtml(activeType.unit || 'cm')}</p>
              </div>
              <div style="display:flex; gap:6px; align-items:center;">
                ${activeType.isCustom ? `
                  <button type="button" id="btn-del-custom-mtype" class="btn btn-danger btn-xs" title="Excluir medida personalizada">Excluir Tipo</button>
                ` : ''}
                <button type="button" id="btn-quick-reg-active-m" class="btn btn-primary btn-xs">+ Medir</button>
              </div>
            </div>

            <div class="kpi-grid" style="margin-bottom:12px;">
              <div class="glass-surface kpi-box">
                <span class="kpi-value">${lastRec ? `${formatDecimal(lastRec.value, 1)} ${escapeHtml(lastRec.unit)}` : '—'}</span>
                <span class="kpi-label">Última</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value" style="font-size:1rem;">
                  ${deltaPrev !== null ? `${deltaPrev > 0 ? '+' : ''}${formatDecimal(deltaPrev, 1)} ${escapeHtml(lastRec.unit)}` : '—'}
                </span>
                <span class="kpi-label">vs. Anterior</span>
              </div>
              <div class="glass-surface kpi-box">
                <span class="kpi-value" style="font-size:1rem;">
                  ${deltaFirst !== null ? `${deltaFirst > 0 ? '+' : ''}${formatDecimal(deltaFirst, 1)} ${escapeHtml(lastRec.unit)}` : '—'}
                </span>
                <span class="kpi-label">vs. Inicial</span>
              </div>
            </div>

            ${renderTimelineLineChartSVG({
              title: activeType.name,
              unit: activeType.unit || 'cm',
              points: chartPoints,
              decimals: 1,
              emptyText: `Nenhuma medida registrada para ${activeType.name} ainda.`,
              singlePointHint: `Apenas 1 registro de ${activeType.name}. Adicione outra medição em data posterior para comparar.`
            })}

            ${typeRecordsAsc.length >= 2 ? `
              <div style="margin-top:12px; padding:10px 12px; border-radius:12px; background:var(--bg-input);">
                <span class="form-label" style="display:block; margin-bottom:6px;">Comparar Duas Datas (${escapeHtml(activeType.name)})</span>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
                  <select id="cmp-m-a" class="select" style="padding:7px 8px; font-size:0.78rem;">
                    ${typeRecordsAsc.map((r, i) => `
                      <option value="${r.id}" ${i === 0 ? 'selected' : ''}>${formatDateBR(r.date, true)} (${formatDecimal(r.value, 1)} ${escapeHtml(r.unit)})</option>
                    `).join('')}
                  </select>
                  <select id="cmp-m-b" class="select" style="padding:7px 8px; font-size:0.78rem;">
                    ${typeRecordsAsc.map((r, i) => `
                      <option value="${r.id}" ${i === typeRecordsAsc.length - 1 ? 'selected' : ''}>${formatDateBR(r.date, true)} (${formatDecimal(r.value, 1)} ${escapeHtml(r.unit)})</option>
                    `).join('')}
                  </select>
                </div>
                <div id="cmp-m-result" style="display:flex; justify-content:space-between; align-items:center; font-size:0.8rem;"></div>
              </div>
            ` : ''}
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="form-label">Histórico de ${escapeHtml(activeType.name)} (${typeRecordsDesc.length})</span>
          </div>

          ${typeRecordsDesc.length === 0 ? `
            <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
              Sem registros para ${escapeHtml(activeType.name)}. Clique em "+ Medir" para adicionar o primeiro.
            </div>
          ` : `
            <div class="list-stack">
              ${typeRecordsDesc.map((rec) => {
                const d = recDeltaPrev[rec.id];
                return `
                  <div class="glass-surface item-row">
                    <div style="flex:1; min-width:0;">
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <strong style="font-size:0.98rem; color:var(--accent);">${formatDecimal(rec.value, 1)} ${escapeHtml(rec.unit)}</strong>
                        ${formatDeltaBadge(d, rec.unit, 1)}
                        <span class="badge badge-muted">${formatDateBR(rec.date, true)} • ${escapeHtml(rec.time || '--:--')}</span>
                      </div>
                      ${rec.notes ? `<div style="font-size:0.75rem; color:var(--text-secondary); margin-top:4px;">${escapeHtml(rec.notes)}</div>` : ''}
                    </div>
                    <div style="display:flex; gap:6px; flex-shrink:0;">
                      <button type="button" class="btn btn-secondary btn-xs" data-edit-meas="${rec.id}">Editar</button>
                      <button type="button" class="btn btn-danger btn-xs" data-del-meas="${rec.id}">✕</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        ` : ''}
      `;

      // Atualiza resultado da comparação entre datas de medidas
      function updateMeasureComparison() {
        const selA = body.querySelector('#cmp-m-a');
        const selB = body.querySelector('#cmp-m-b');
        const resEl = body.querySelector('#cmp-m-result');
        if (!selA || !selB || !resEl) return;
        const recA = typeRecordsAsc.find((r) => r.id === selA.value);
        const recB = typeRecordsAsc.find((r) => r.id === selB.value);
        if (!recA || !recB) return;
        const diff = Number(recB.value) - Number(recA.value);
        const pct = Number(recA.value) > 0 ? (diff / Number(recA.value)) * 100 : 0;
        const sign = diff > 0 ? '+' : '';
        resEl.innerHTML = `
          <span style="color:var(--text-secondary);">Diferença (${formatDateBR(recA.date, false)} → ${formatDateBR(recB.date, false)}):</span>
          <strong style="color:var(--accent);">${sign}${formatDecimal(diff, 1)} ${escapeHtml(recB.unit)} (${sign}${formatDecimal(pct, 1)}%)</strong>
        `;
      }
      updateMeasureComparison();
      const cmpA = body.querySelector('#cmp-m-a');
      const cmpB = body.querySelector('#cmp-m-b');
      if (cmpA) cmpA.onchange = updateMeasureComparison;
      if (cmpB) cmpB.onchange = updateMeasureComparison;

      body.querySelectorAll('[data-select-mtype]').forEach((btn) => {
        btn.onclick = () => {
          selectedMeasureTypeId = btn.dataset.selectMtype;
          renderMeasurementsTab(body);
        };
      });

      body.querySelector('#btn-new-measurement').onclick = () =>
        openMeasurementModal(null, types, selectedMeasureTypeId, (savedTypeId) => {
          if (savedTypeId) selectedMeasureTypeId = savedTypeId;
          renderMeasurementsTab(body);
        }, showToast);

      const quickActiveBtn = body.querySelector('#btn-quick-reg-active-m');
      if (quickActiveBtn && activeType) {
        quickActiveBtn.onclick = () =>
          openMeasurementModal(null, types, activeType.id, () => renderMeasurementsTab(body), showToast);
      }

      body.querySelector('#btn-new-mtype').onclick = () =>
        openCreateMeasurementTypeModal(types, (newTypeId) => {
          selectedMeasureTypeId = newTypeId;
          renderMeasurementsTab(body);
        }, showToast);

      const delTypeBtn = body.querySelector('#btn-del-custom-mtype');
      if (delTypeBtn && activeType && activeType.isCustom) {
        delTypeBtn.onclick = async () => {
          const linked = rawMeasurements.filter((m) => m.typeId === activeType.id);
          for (const rec of linked) {
            await deleteItem('body_measurements', rec.id);
          }
          await deleteItem('body_measurement_types', activeType.id);
          selectedMeasureTypeId = '';
          showToast(`Medida "${activeType.name}" removida`);
          renderMeasurementsTab(body);
        };
      }

      body.querySelectorAll('[data-edit-meas]').forEach((btn) => {
        btn.onclick = () => {
          const rec = rawMeasurements.find((m) => m.id === btn.dataset.editMeas);
          if (rec) {
            openMeasurementModal(rec, types, rec.typeId, () => renderMeasurementsTab(body), showToast);
          }
        };
      });

      body.querySelectorAll('[data-del-meas]').forEach((btn) => {
        btn.onclick = async () => {
          await deleteItem('body_measurements', btn.dataset.delMeas);
          showToast('Registro de medida excluído');
          renderMeasurementsTab(body);
        };
      });
    }

    function openCreateMeasurementTypeModal(existingTypes, onCreated, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">Nova Medida Personalizada</h2>
          <button type="button" id="close-mtype-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Nome da Medida</label>
          <input id="inp-mtype-name" class="input" placeholder="Ex: Ombros, Pescoço, Braço Direito" />
        </div>

        <div class="form-group">
          <label class="form-label">Unidade de Medida</label>
          <select id="inp-mtype-unit" class="select">
            <option value="cm" selected>Centímetros (cm)</option>
            <option value="mm">Milímetros (mm)</option>
            <option value="pol">Polegadas (pol)</option>
            <option value="%">Percentual (%)</option>
          </select>
        </div>

        <button type="button" id="btn-save-mtype" class="btn btn-primary btn-block">Criar Medida</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-mtype-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelector('#btn-save-mtype').onclick = async () => {
        const name = String(modal.querySelector('#inp-mtype-name').value || '').trim();
        const unit = String(modal.querySelector('#inp-mtype-unit').value || 'cm').trim() || 'cm';

        if (!name) {
          toastFn('Informe o nome da medida');
          return;
        }
        const duplicate = existingTypes.some((t) => t.name.toLowerCase() === name.toLowerCase());
        if (duplicate) {
          toastFn('Já existe uma medida com esse nome');
          return;
        }

        const newItem = {
          id: 'mtype-custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
          name,
          unit,
          isCustom: true,
          order: existingTypes.length + 1,
          createdAt: new Date().toISOString()
        };

        await putItem('body_measurement_types', newItem);
        backdrop.classList.add('hidden');
        toastFn(`Medida "${name}" criada!`);
        onCreated(newItem.id);
      };
    }

    function openMeasurementModal(existing, types, defaultTypeId, onSaved, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      const initialType = types.find((t) => t.id === (existing ? existing.typeId : defaultTypeId)) || types[0];
      const draft = existing
        ? JSON.parse(JSON.stringify(existing))
        : {
            id: null,
            typeId: initialType ? initialType.id : '',
            typeName: initialType ? initialType.name : '',
            value: '',
            unit: initialType ? (initialType.unit || 'cm') : 'cm',
            date: getLocalDateKey(),
            time: getLocalTimeStr(),
            notes: ''
          };

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">${existing ? 'Editar Medida Corporal' : 'Registrar Medida Corporal'}</h2>
          <button type="button" id="close-meas-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Medida</label>
          <select id="inp-meas-type" class="select">
            ${types.map((t) => `
              <option value="${t.id}" ${t.id === draft.typeId ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.unit || 'cm')})</option>
            `).join('')}
          </select>
        </div>

        <div style="display:grid; grid-template-columns:1fr 110px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Valor</label>
            <input id="inp-meas-value" type="number" inputmode="decimal" step="0.1" min="0.1" max="500" class="input" placeholder="Ex: 38.5" value="${draft.value}" />
          </div>
          <div class="form-group">
            <label class="form-label">Unidade</label>
            <input id="inp-meas-unit" class="input" value="${escapeHtml(draft.unit)}" />
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 120px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Data</label>
            <input id="inp-meas-date" type="date" class="input" value="${escapeHtml(draft.date)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Horário</label>
            <input id="inp-meas-time" type="time" class="input" value="${escapeHtml(draft.time)}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Observação (opcional)</label>
          <input id="inp-meas-notes" class="input" placeholder="Ex: Relaxado, lado direito..." value="${escapeHtml(draft.notes || '')}" />
        </div>

        <button type="button" id="btn-save-meas" class="btn btn-primary btn-block">Salvar Medida</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-meas-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      const typeSel = modal.querySelector('#inp-meas-type');
      const unitInp = modal.querySelector('#inp-meas-unit');
      typeSel.onchange = () => {
        const chosen = types.find((t) => t.id === typeSel.value);
        if (chosen && unitInp) {
          unitInp.value = chosen.unit || 'cm';
        }
      };

      modal.querySelector('#btn-save-meas').onclick = async () => {
        const chosenType = types.find((t) => t.id === typeSel.value);
        const rawVal = String(modal.querySelector('#inp-meas-value').value || '').replace(',', '.');
        const value = Math.round((Number(rawVal) || 0) * 100) / 100;
        const unit = String(unitInp.value || (chosenType ? chosenType.unit : 'cm')).trim() || 'cm';
        const date = modal.querySelector('#inp-meas-date').value || getLocalDateKey();
        const time = modal.querySelector('#inp-meas-time').value || getLocalTimeStr();
        const notes = String(modal.querySelector('#inp-meas-notes').value || '').trim();

        if (!chosenType) {
          toastFn('Selecione uma medida válida');
          return;
        }
        if (!value || value <= 0 || value > 1000) {
          toastFn('Informe um valor válido para a medida');
          return;
        }

        const nowIso = new Date().toISOString();
        const record = {
          id: draft.id || ('bm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
          typeId: chosenType.id,
          typeName: chosenType.name,
          value,
          unit,
          date,
          time,
          timestamp: `${date}T${time}:00`,
          notes,
          createdAt: draft.createdAt || nowIso,
          updatedAt: nowIso
        };

        await putItem('body_measurements', record);
        backdrop.classList.add('hidden');
        toastFn(`${chosenType.name}: ${formatDecimal(value, 1)} ${unit} salvo!`);
        onSaved(chosenType.id);
      };
    }

    // =========================================================================
    // 3. FOTOS DE EVOLUÇÃO (LOCAL, OTIMIZADO COM MINIATURAS & COMPARAÇÃO)
    // =========================================================================
    async function renderPhotosTab(body) {
      cleanupUrls();
      const [allPhotos, allWeights] = await Promise.all([
        getAll('progress_photos'),
        getAll('body_weights')
      ]);

      const photosDesc = sortChronologicalDesc(allPhotos);
      const photosAsc = [...photosDesc].reverse();
      const totalBytes = photosDesc.reduce((acc, p) => acc + (Number(p.sizeBytes) || 0), 0);
      const totalMbLabel = totalBytes < 1024 * 1024
        ? `${Math.max(1, Math.round(totalBytes / 1024))} KB`
        : `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;

      const visiblePhotos = photosDesc.slice(0, photoGalleryLimit);
      const hasMore = photosDesc.length > visiblePhotos.length;

      body.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:8px;">
            <div>
              <h2 class="card-title">Fotos de Evolução</h2>
              <p class="card-subtitle">
                ${photosDesc.length} ${photosDesc.length === 1 ? 'foto local' : 'fotos locais'}
                ${photosDesc.length > 0 ? ` • ${totalMbLabel} armazenados` : ''}
              </p>
            </div>
            <div style="display:flex; gap:6px;">
              ${photosDesc.length >= 2 ? `
                <button type="button" id="btn-compare-photos" class="btn btn-secondary btn-sm">Comparar</button>
              ` : ''}
              <button type="button" id="btn-import-photo" class="btn btn-primary btn-sm">+ Importar</button>
            </div>
          </div>
          <p class="card-subtitle">
            Armazenadas exclusivamente no seu dispositivo com otimização automática de miniaturas e compressão inteligente.
          </p>
        </div>

        ${photosDesc.length === 0 ? `
          <div class="glass-surface card" style="text-align:center; padding:24px 16px;">
            <p class="card-subtitle" style="margin-bottom:12px;">
              Nenhuma fotografia registrada ainda. Importe fotos do seu dispositivo para acompanhar sua evolução visual por data.
            </p>
            <button type="button" id="btn-empty-import-photo" class="btn btn-primary btn-sm">+ Importar Primeira Foto</button>
          </div>
        ` : `
          <div class="photo-gallery-grid">
            ${visiblePhotos.map((photo) => {
              const thumbUrl = createMediaUrl(photo, true, activeObjectUrls);
              return `
                <button type="button" class="photo-thumb-card" data-view-photo="${photo.id}">
                  <img src="${thumbUrl}" alt="Foto de evolução em ${formatDateBR(photo.date, true)}" loading="lazy" />
                  <div class="photo-thumb-overlay">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
                      <strong>${formatDateBR(photo.date, true)}</strong>
                      ${photo.category ? `<span class="badge" style="font-size:0.62rem; padding:2px 6px;">${escapeHtml(photo.category)}</span>` : ''}
                    </div>
                    ${photo.notes ? `<span class="photo-thumb-note">${escapeHtml(photo.notes)}</span>` : ''}
                  </div>
                </button>
              `;
            }).join('')}
          </div>

          ${hasMore ? `
            <button type="button" id="btn-load-more-photos" class="btn btn-secondary btn-block">
              Carregar mais fotos (${photosDesc.length - visiblePhotos.length} restantes)
            </button>
          ` : ''}
        `}
      `;

      const openImport = () => openPhotoImportModal(() => renderPhotosTab(body), showToast);
      body.querySelector('#btn-import-photo').onclick = openImport;
      const emptyBtn = body.querySelector('#btn-empty-import-photo');
      if (emptyBtn) emptyBtn.onclick = openImport;

      const cmpBtn = body.querySelector('#btn-compare-photos');
      if (cmpBtn) {
        cmpBtn.onclick = () => openPhotoCompareModal(photosAsc, allWeights);
      }

      const loadMoreBtn = body.querySelector('#btn-load-more-photos');
      if (loadMoreBtn) {
        loadMoreBtn.onclick = () => {
          photoGalleryLimit += 12;
          renderPhotosTab(body);
        };
      }

      body.querySelectorAll('[data-view-photo]').forEach((btn) => {
        btn.onclick = () => {
          const photo = photosDesc.find((p) => p.id === btn.dataset.viewPhoto);
          if (photo) {
            openSinglePhotoModal(photo, () => renderPhotosTab(body), showToast);
          }
        };
      });
    }

    function openPhotoImportModal(onSaved, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');
      let selectedFile = null;
      let previewUrl = '';

      function closeClean() {
        if (previewUrl) {
          try { URL.revokeObjectURL(previewUrl); } catch (_) {}
          previewUrl = '';
        }
        backdrop.classList.add('hidden');
      }

      modal.innerHTML = `
        <div class="card-header">
          <div>
            <h2 class="card-title">Importar Foto de Evolução</h2>
            <p class="card-subtitle">Otimização local automática</p>
          </div>
          <button type="button" id="close-photo-import" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Selecionar Imagem do Dispositivo</label>
          <input id="inp-photo-file" type="file" accept="image/*" class="input" style="padding:8px;" />
        </div>

        <div id="photo-import-preview" class="hidden" style="margin-bottom:12px; border-radius:14px; overflow:hidden; border:1px solid var(--border-glass); background:var(--bg-input); text-align:center;">
          <img id="photo-import-img" alt="Pré-visualização" style="max-height:210px; width:auto; max-width:100%; display:inline-block;" />
        </div>

        <div style="display:grid; grid-template-columns:1fr 110px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Data</label>
            <input id="inp-photo-date" type="date" class="input" value="${getLocalDateKey()}" />
          </div>
          <div class="form-group">
            <label class="form-label">Horário</label>
            <input id="inp-photo-time" type="time" class="input" value="${getLocalTimeStr()}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Ângulo / Categoria</label>
          <select id="inp-photo-cat" class="select">
            <option value="Frente">Frente</option>
            <option value="Costas">Costas</option>
            <option value="Lateral">Lateral</option>
            <option value="Geral">Geral</option>
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Observações (opcional)</label>
          <input id="inp-photo-notes" class="input" placeholder="Ex: Em jejum, luz natural, início do ciclo..." />
        </div>

        <button type="button" id="btn-save-photo" class="btn btn-primary btn-block">Salvar Fotografia</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-photo-import').onclick = closeClean;
      backdrop.onclick = (e) => {
        if (e.target === backdrop) closeClean();
      };

      const fileInp = modal.querySelector('#inp-photo-file');
      fileInp.onchange = () => {
        const f = fileInp.files && fileInp.files[0];
        if (!f) return;
        selectedFile = f;
        if (previewUrl) {
          try { URL.revokeObjectURL(previewUrl); } catch (_) {}
        }
        previewUrl = URL.createObjectURL(f);
        const box = modal.querySelector('#photo-import-preview');
        const img = modal.querySelector('#photo-import-img');
        if (box && img) {
          img.src = previewUrl;
          box.classList.remove('hidden');
        }
      };

      const saveBtn = modal.querySelector('#btn-save-photo');
      saveBtn.onclick = async () => {
        if (!selectedFile) {
          toastFn('Selecione uma imagem do dispositivo primeiro');
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = 'Otimizando e salvando...';
        try {
          const processed = await processProgressImageFile(selectedFile);
          const date = modal.querySelector('#inp-photo-date').value || getLocalDateKey();
          const time = modal.querySelector('#inp-photo-time').value || getLocalTimeStr();
          const category = modal.querySelector('#inp-photo-cat').value || 'Geral';
          const notes = String(modal.querySelector('#inp-photo-notes').value || '').trim();
          const nowIso = new Date().toISOString();

          const photoRecord = {
            id: 'photo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            date,
            time,
            timestamp: `${date}T${time}:00`,
            category,
            notes,
            imageBlob: processed.imageBlob,
            imageDataUrl: processed.imageDataUrl,
            thumbBlob: processed.thumbBlob,
            thumbDataUrl: processed.thumbDataUrl,
            width: processed.width,
            height: processed.height,
            sizeBytes: processed.sizeBytes,
            createdAt: nowIso,
            updatedAt: nowIso
          };

          await putItem('progress_photos', photoRecord);
          closeClean();
          toastFn('Foto salva com sucesso no dispositivo!');
          onSaved();
        } catch (err) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar Fotografia';
          toastFn(err && err.message ? err.message : 'Erro ao processar fotografia');
        }
      };
    }

    // Visualização individual carregando apenas a foto selecionada em resolução completa
    function openSinglePhotoModal(photo, onChanged, toastFn) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');
      const localUrls = [];
      const fullUrl = createMediaUrl(photo, false, localUrls);
      const sizeKb = Math.max(1, Math.round((Number(photo.sizeBytes) || 0) / 1024));

      function closeModal() {
        revokeUrlRegistry(localUrls);
        backdrop.classList.add('hidden');
      }

      modal.innerHTML = `
        <div class="card-header">
          <div>
            <h2 class="card-title">${formatDateBR(photo.date, true)} • ${escapeHtml(photo.time || '--:--')}</h2>
            <p class="card-subtitle">${escapeHtml(photo.category || 'Geral')} • ${photo.width || '?'}×${photo.height || '?'}px (${sizeKb} KB)</p>
          </div>
          <button type="button" id="close-single-photo" class="icon-btn glass-btn">✕</button>
        </div>

        <div style="border-radius:14px; overflow:hidden; border:1px solid var(--border-glass); background:var(--bg-input); margin-bottom:12px; text-align:center;">
          <img src="${fullUrl}" alt="Foto de evolução" style="width:100%; max-height:54dvh; object-fit:contain; display:block;" />
        </div>

        <div style="display:grid; grid-template-columns:1fr 110px; gap:8px;">
          <div class="form-group">
            <label class="form-label">Data</label>
            <input id="edit-photo-date" type="date" class="input" value="${escapeHtml(photo.date)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Horário</label>
            <input id="edit-photo-time" type="time" class="input" value="${escapeHtml(photo.time || '')}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Observações</label>
          <input id="edit-photo-notes" class="input" placeholder="Adicione observações..." value="${escapeHtml(photo.notes || '')}" />
        </div>

        <div style="display:grid; grid-template-columns:1fr auto; gap:8px;">
          <button type="button" id="btn-update-photo-meta" class="btn btn-primary">Salvar Alterações</button>
          <button type="button" id="btn-delete-photo" class="btn btn-danger">Excluir Foto</button>
        </div>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-single-photo').onclick = closeModal;
      backdrop.onclick = (e) => {
        if (e.target === backdrop) closeModal();
      };

      modal.querySelector('#btn-update-photo-meta').onclick = async () => {
        const updated = Object.assign({}, photo, {
          date: modal.querySelector('#edit-photo-date').value || photo.date,
          time: modal.querySelector('#edit-photo-time').value || photo.time,
          notes: String(modal.querySelector('#edit-photo-notes').value || '').trim(),
          updatedAt: new Date().toISOString()
        });
        updated.timestamp = `${updated.date}T${updated.time || '00:00'}:00`;
        await putItem('progress_photos', updated);
        closeModal();
        toastFn('Informações da foto atualizadas!');
        onChanged();
      };

      modal.querySelector('#btn-delete-photo').onclick = async () => {
        await deleteItem('progress_photos', photo.id);
        closeModal();
        toastFn('Fotografia excluída sem afetar outros registros');
        onChanged();
      };
    }

    // Comparação entre fotografias de datas diferentes (carregando apenas as 2 selecionadas)
    function openPhotoCompareModal(photosAsc, allWeights) {
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');
      const compareUrls = [];

      let leftId = photosAsc[0].id;
      let rightId = photosAsc[photosAsc.length - 1].id;

      function findNearestWeight(targetDateKey) {
        if (!allWeights || allWeights.length === 0) return null;
        const targetMs = parseLocalDateKey(targetDateKey).getTime();
        let best = null;
        let bestDiff = Infinity;
        for (const w of allWeights) {
          const diff = Math.abs(parseLocalDateKey(w.date).getTime() - targetMs);
          if (diff <= 3 * 86400000 && diff < bestDiff) {
            best = w;
            bestDiff = diff;
          }
        }
        return best;
      }

      function closeCompare() {
        revokeUrlRegistry(compareUrls);
        backdrop.classList.add('hidden');
      }

      function drawCompare() {
        revokeUrlRegistry(compareUrls);
        const photoA = photosAsc.find((p) => p.id === leftId) || photosAsc[0];
        const photoB = photosAsc.find((p) => p.id === rightId) || photosAsc[photosAsc.length - 1];

        const urlA = createMediaUrl(photoA, false, compareUrls);
        const urlB = createMediaUrl(photoB, false, compareUrls);

        const daysDiff = Math.round(
          (parseLocalDateKey(photoB.date).getTime() - parseLocalDateKey(photoA.date).getTime()) / 86400000
        );
        const sameDate = photoA.date === photoB.date;

        const wA = findNearestWeight(photoA.date);
        const wB = findNearestWeight(photoB.date);

        modal.innerHTML = `
          <div class="card-header">
            <div>
              <h2 class="card-title">Comparar Evolução Visual</h2>
              <p class="card-subtitle">
                ${sameDate
                  ? 'Mesma data selecionada — escolha datas diferentes para comparar evolução'
                  : `${Math.abs(daysDiff)} ${Math.abs(daysDiff) === 1 ? 'dia' : 'dias'} de diferença`}
              </p>
            </div>
            <button type="button" id="close-compare-photos" class="icon-btn glass-btn">✕</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
            <div>
              <label class="form-label">Foto Base (A)</label>
              <select id="sel-photo-a" class="select" style="padding:7px; font-size:0.76rem;">
                ${photosAsc.map((p) => `
                  <option value="${p.id}" ${p.id === photoA.id ? 'selected' : ''}>${formatDateBR(p.date, true)} • ${escapeHtml(p.category || 'Geral')}</option>
                `).join('')}
              </select>
            </div>
            <div>
              <label class="form-label">Foto Comparada (B)</label>
              <select id="sel-photo-b" class="select" style="padding:7px; font-size:0.76rem;">
                ${photosAsc.map((p) => `
                  <option value="${p.id}" ${p.id === photoB.id ? 'selected' : ''}>${formatDateBR(p.date, true)} • ${escapeHtml(p.category || 'Geral')}</option>
                `).join('')}
              </select>
            </div>
          </div>

          <div class="photo-compare-grid">
            <div class="glass-surface" style="padding:8px;">
              <div class="photo-compare-frame">
                <img src="${urlA}" alt="Foto A" />
              </div>
              <div style="margin-top:6px; font-size:0.74rem;">
                <strong>${formatDateBR(photoA.date, true)}</strong> • ${escapeHtml(photoA.time || '')}
                ${wA ? `<div style="color:var(--accent); font-weight:700;">Peso próx.: ${formatDecimal(wA.weightKg, 2)} kg</div>` : ''}
                ${photoA.notes ? `<div style="color:var(--text-secondary); margin-top:2px;">${escapeHtml(photoA.notes)}</div>` : ''}
              </div>
            </div>

            <div class="glass-surface" style="padding:8px;">
              <div class="photo-compare-frame">
                <img src="${urlB}" alt="Foto B" />
              </div>
              <div style="margin-top:6px; font-size:0.74rem;">
                <strong>${formatDateBR(photoB.date, true)}</strong> • ${escapeHtml(photoB.time || '')}
                ${wB ? `<div style="color:var(--accent); font-weight:700;">Peso próx.: ${formatDecimal(wB.weightKg, 2)} kg</div>` : ''}
                ${photoB.notes ? `<div style="color:var(--text-secondary); margin-top:2px;">${escapeHtml(photoB.notes)}</div>` : ''}
              </div>
            </div>
          </div>
        `;

        modal.querySelector('#close-compare-photos').onclick = closeCompare;
        backdrop.onclick = (e) => {
          if (e.target === backdrop) closeCompare();
        };
        modal.querySelector('#sel-photo-a').onchange = (e) => {
          leftId = e.target.value;
          drawCompare();
        };
        modal.querySelector('#sel-photo-b').onchange = (e) => {
          rightId = e.target.value;
          drawCompare();
        };
      }

      backdrop.classList.remove('hidden');
      drawCompare();
    }

    await render();
  }

  window.Atlas.body = {
    sortChronologicalAsc,
    sortChronologicalDesc,
    resolvePeriodBounds,
    computeBodyDashboardSummary,
    renderBodyView
  };
})();
