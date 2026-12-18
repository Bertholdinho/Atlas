(function () {
  window.Atlas = window.Atlas || {};

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNum(val, decimals) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function renderVolumeBarChartSVG(series) {
    const width = 340;
    const height = 148;
    const maxVal = Math.max(...series.map((d) => d.value), 1000);
    const barW = 28;
    const gap = (width - series.length * barW) / (series.length + 1);

    const bars = series.map((d, idx) => {
      const x = gap + idx * (barW + gap);
      const barH = Math.max(6, Math.round((d.value / maxVal) * 96));
      const y = 114 - barH;
      const valLabel = d.value >= 1000 ? `${(d.value / 1000).toFixed(1)}k` : (d.value || '');
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="8"
            fill="${d.value > 0 ? 'var(--accent)' : 'var(--bg-input)'}" opacity="${d.value > 0 ? '0.9' : '0.6'}" />
          <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" fill="var(--text-secondary)" font-size="9" font-weight="700">${valLabel}</text>
          <text x="${x + barW / 2}" y="134" text-anchor="middle" fill="var(--text-secondary)" font-size="10" font-weight="600">${d.label}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="148" role="img" aria-label="Gráfico de volume semanal">
        <line x1="8" y1="114" x2="${width - 8}" y2="114" stroke="var(--border-glass)" stroke-width="1" />
        ${bars}
      </svg>
    `;
  }

  function renderMuscleBarsSVG(muscleVolume) {
    const entries = Object.entries(muscleVolume).sort((a, b) => b[1] - a[1]);
    if (!entries.length) {
      return `<p class="card-subtitle">Sem dados de volume muscular neste período.</p>`;
    }
    const maxVal = Math.max(...entries.map(([, v]) => v), 1);

    return `
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${entries.map(([muscle, val]) => {
          const pct = Math.max(8, Math.round((val / maxVal) * 100));
          return `
            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.78rem; margin-bottom:4px;">
                <span style="font-weight:600;">${escapeHtml(muscle)}</span>
                <span style="color:var(--text-secondary);">${val.toLocaleString('pt-BR')} kg</span>
              </div>
              <svg width="100%" height="10" viewBox="0 0 300 10" preserveAspectRatio="none">
                <rect x="0" y="0" width="300" height="10" rx="5" fill="var(--bg-input)" />
                <rect x="0" y="0" width="${pct * 3}" height="10" rx="5" fill="var(--accent)" />
              </svg>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderExerciseProgressSVG(points) {
    if (!points || points.length === 0) {
      return `<p class="card-subtitle">Sem histórico suficiente para este exercício no período.</p>`;
    }
    const width = 340;
    const height = 148;
    const maxVal = Math.max(...points.map((p) => p.maxWeight), 10);
    const minVal = Math.min(...points.map((p) => p.maxWeight), 0);
    const span = Math.max(5, maxVal - minVal);

    if (points.length === 1) {
      return `
        <div style="padding:12px; border-radius:12px; background:var(--bg-input); display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(points[0].dateLabel)}</span>
          <strong style="color:var(--accent);">${points[0].maxWeight} kg (1RM est: ${points[0].est1RM} kg)</strong>
        </div>
        <p class="card-subtitle" style="margin-top:6px;">Registre mais sessões deste exercício para visualizar a linha de progressão.</p>
      `;
    }

    const leftPad = 42;
    const rightPad = 18;
    const topY = 22;
    const bottomY = 108;

    const coords = points.map((p, i) => {
      const x = leftPad + (i / (points.length - 1)) * (width - leftPad - rightPad);
      const y = bottomY - ((p.maxWeight - minVal) / span) * (bottomY - topY);
      return { x, y, ...p };
    });

    const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const labelStep = Math.max(1, Math.ceil(coords.length / 6));

    return `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="148" role="img" aria-label="Evolução de carga (kg)">
        <line x1="${leftPad}" y1="${topY}" x2="${width - rightPad}" y2="${topY}" stroke="var(--border-glass)" stroke-width="0.8" stroke-dasharray="3 3" />
        <line x1="${leftPad}" y1="${bottomY}" x2="${width - rightPad}" y2="${bottomY}" stroke="var(--border-glass)" stroke-width="1" />
        <text x="${leftPad - 6}" y="${topY + 3}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${maxVal}kg</text>
        <text x="${leftPad - 6}" y="${bottomY}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${minVal}kg</text>
        <polyline fill="none" stroke="var(--accent)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}" />
        ${coords.map((c, idx) => {
          const showVal = coords.length <= 7 || idx === 0 || idx === coords.length - 1;
          const showDate = idx === 0 || idx === coords.length - 1 || idx % labelStep === 0;
          return `
            <g>
              <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="var(--accent)" />
              ${showVal ? `<text x="${c.x.toFixed(1)}" y="${(c.y - 7).toFixed(1)}" text-anchor="middle" fill="var(--text-primary)" font-size="8.5" font-weight="700">${c.maxWeight}kg</text>` : ''}
              ${showDate ? `<text x="${c.x.toFixed(1)}" y="128" text-anchor="middle" fill="var(--text-secondary)" font-size="8.5">${escapeHtml(c.dateLabel)}</text>` : ''}
            </g>
          `;
        }).join('')}
      </svg>
    `;
  }

  function renderHydrationRingSVG(consumedMl, goalMl) {
    const safeGoal = Math.max(1, Number(goalMl) || 2500);
    const safeConsumed = Math.max(0, Number(consumedMl) || 0);
    const pct = Math.min(100, Math.round((safeConsumed / safeGoal) * 100));
    const realPct = Math.round((safeConsumed / safeGoal) * 100);
    const r = 46;
    const circ = 2 * Math.PI * r;
    const offset = circ - (pct / 100) * circ;

    return `
      <svg width="116" height="116" viewBox="0 0 116 116" role="img" aria-label="Progresso de hidratação ${realPct}%">
        <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--bg-input)" stroke-width="10" />
        <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--accent)" stroke-width="10"
          stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
          transform="rotate(-90 58 58)" />
        <text x="58" y="55" text-anchor="middle" fill="var(--text-primary)" font-size="18" font-weight="800">${realPct}%</text>
        <text x="58" y="72" text-anchor="middle" fill="var(--text-secondary)" font-size="9.5" font-weight="600">da meta</text>
      </svg>
    `;
  }

  function renderHydrationBarChartSVG(series, goalMl) {
    const width = 340;
    const height = 148;
    const safeGoal = Math.max(500, Number(goalMl) || 2500);
    const maxVal = Math.max(...series.map((d) => d.value), safeGoal);
    const count = Math.max(1, series.length);
    const barW = count <= 8 ? 26 : Math.max(6, Math.floor((width - 28) / count) - 3);
    const gap = (width - count * barW) / (count + 1);
    const goalY = 114 - Math.round((safeGoal / maxVal) * 94);

    const bars = series.map((d, idx) => {
      const x = gap + idx * (barW + gap);
      const barH = Math.max(4, Math.round((d.value / maxVal) * 94));
      const y = 114 - barH;
      const reached = d.value >= safeGoal;
      const valLabel = count <= 8 && d.value > 0 ? `${(d.value / 1000).toFixed(1)}L` : '';
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="${count <= 8 ? 7 : 3}"
            fill="${d.value === 0 ? 'var(--bg-input)' : (reached ? 'var(--success)' : 'var(--accent)')}"
            opacity="${d.value > 0 ? '0.92' : '0.55'}" />
          ${valLabel ? `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" fill="var(--text-secondary)" font-size="8.5" font-weight="700">${valLabel}</text>` : ''}
          ${d.label ? `<text x="${x + barW / 2}" y="134" text-anchor="middle" fill="var(--text-secondary)" font-size="9.5" font-weight="600">${d.label}</text>` : ''}
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="148" role="img" aria-label="Gráfico de hidratação">
        <line x1="8" y1="114" x2="${width - 8}" y2="114" stroke="var(--border-glass)" stroke-width="1" />
        <line x1="8" y1="${goalY}" x2="${width - 8}" y2="${goalY}" stroke="var(--warning)" stroke-width="1.2" stroke-dasharray="4 3" />
        ${bars}
      </svg>
    `;
  }

  function renderNutritionConsistencyChartSVG(series) {
    const width = 340;
    const height = 148;
    const barW = 28;
    const gap = (width - series.length * barW) / (series.length + 1);

    const bars = series.map((d, idx) => {
      const x = gap + idx * (barW + gap);
      const pct = Math.max(0, Math.min(100, Number(d.value) || 0));
      const barH = Math.max(6, Math.round((pct / 100) * 94));
      const y = 114 - barH;
      const color = d.planned === 0
        ? 'var(--bg-input)'
        : pct >= 80
          ? 'var(--success)'
          : pct >= 50
            ? 'var(--warning)'
            : 'var(--danger)';
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="8"
            fill="${color}" opacity="${d.planned > 0 ? '0.9' : '0.55'}" />
          <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" fill="var(--text-secondary)" font-size="9" font-weight="700">${d.planned > 0 ? pct + '%' : '—'}</text>
          <text x="${x + barW / 2}" y="134" text-anchor="middle" fill="var(--text-secondary)" font-size="10" font-weight="600">${d.label}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="148" role="img" aria-label="Gráfico de consistência alimentar">
        <line x1="8" y1="114" x2="${width - 8}" y2="114" stroke="var(--border-glass)" stroke-width="1" />
        ${bars}
      </svg>
    `;
  }

  /**
   * Gráfico temporal genérico com título, unidade, datas e escala numérica real.
   * Nunca inventa dados quando houver 0 ou 1 registro.
   */
  function renderTimelineLineChartSVG({
    title = '',
    unit = 'kg',
    points = [],
    decimals = 1,
    emptyText = 'Nenhum registro encontrado neste período.',
    singlePointHint = 'Registre mais um ponto em data posterior para visualizar a linha de evolução.'
  }) {
    if (!Array.isArray(points) || points.length === 0) {
      return `
        <div style="padding:14px; border-radius:12px; background:var(--bg-input); text-align:center;">
          <p class="card-subtitle">${escapeHtml(emptyText)}</p>
        </div>
      `;
    }

    if (points.length === 1) {
      const p = points[0];
      return `
        <div style="padding:12px; border-radius:12px; background:var(--bg-input); display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div>
            <div style="font-size:0.74rem; color:var(--text-secondary);">${escapeHtml(title || 'Registro único')} • ${escapeHtml(p.dateLabel)}</div>
            <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">${escapeHtml(singlePointHint)}</div>
          </div>
          <strong style="font-size:1rem; color:var(--accent); white-space:nowrap;">${formatNum(p.value, decimals)} ${escapeHtml(unit)}</strong>
        </div>
      `;
    }

    const width = 340;
    const height = 166;
    const leftPad = 46;
    const rightPad = 18;
    const topY = 26;
    const bottomY = 122;

    const values = points.map((p) => Number(p.value));
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = rawMax === rawMin ? Math.max(0.5, rawMax * 0.05) : (rawMax - rawMin) * 0.14;
    const scaleMin = Math.max(0, rawMin - pad);
    const scaleMax = rawMax + pad;
    const span = Math.max(0.1, scaleMax - scaleMin);
    const midVal = (scaleMin + scaleMax) / 2;

    const coords = points.map((p, idx) => {
      const x = leftPad + (idx / (points.length - 1)) * (width - leftPad - rightPad);
      const y = bottomY - ((Number(p.value) - scaleMin) / span) * (bottomY - topY);
      return { x, y, ...p };
    });

    const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPts = `${coords[0].x.toFixed(1)},${bottomY} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${bottomY}`;

    let minIdx = 0;
    let maxIdx = 0;
    coords.forEach((c, idx) => {
      if (Number(c.value) < Number(coords[minIdx].value)) minIdx = idx;
      if (Number(c.value) > Number(coords[maxIdx].value)) maxIdx = idx;
    });

    const dateStep = Math.max(1, Math.ceil(coords.length / 5));

    return `
      <div>
        ${title ? `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; font-size:0.72rem; color:var(--text-secondary);">
            <span>${escapeHtml(title)}</span>
            <span>Unidade: <strong>${escapeHtml(unit)}</strong> (${points.length} registros)</span>
          </div>
        ` : ''}
        <svg viewBox="0 0 ${width} ${height}" width="100%" height="166" role="img" aria-label="${escapeHtml(title || 'Gráfico de evolução')} em ${escapeHtml(unit)}">
          <line x1="${leftPad}" y1="${topY}" x2="${width - rightPad}" y2="${topY}" stroke="var(--border-glass)" stroke-width="0.8" stroke-dasharray="3 3" />
          <line x1="${leftPad}" y1="${((topY + bottomY) / 2).toFixed(1)}" x2="${width - rightPad}" y2="${((topY + bottomY) / 2).toFixed(1)}" stroke="var(--border-glass)" stroke-width="0.8" stroke-dasharray="3 3" />
          <line x1="${leftPad}" y1="${bottomY}" x2="${width - rightPad}" y2="${bottomY}" stroke="var(--border-glass)" stroke-width="1" />

          <text x="${leftPad - 6}" y="${topY + 3}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${formatNum(scaleMax, decimals)}</text>
          <text x="${leftPad - 6}" y="${((topY + bottomY) / 2 + 3).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${formatNum(midVal, decimals)}</text>
          <text x="${leftPad - 6}" y="${bottomY}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${formatNum(scaleMin, decimals)}</text>

          <polygon points="${areaPts}" fill="var(--accent-soft)" opacity="0.65" />
          <polyline fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${linePts}" />

          ${coords.map((c, idx) => {
            const isKeyPoint = coords.length <= 6 || idx === 0 || idx === coords.length - 1 || idx === minIdx || idx === maxIdx;
            const showDate = idx === 0 || idx === coords.length - 1 || idx % dateStep === 0;
            return `
              <g>
                <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isKeyPoint ? 4 : 2.8}" fill="var(--accent)" />
                ${isKeyPoint ? `<text x="${c.x.toFixed(1)}" y="${Math.max(12, c.y - 7).toFixed(1)}" text-anchor="middle" fill="var(--text-primary)" font-size="8.5" font-weight="700">${formatNum(c.value, decimals)}</text>` : ''}
                ${showDate ? `<text x="${c.x.toFixed(1)}" y="142" text-anchor="middle" fill="var(--text-secondary)" font-size="8.5">${escapeHtml(c.dateLabel)}</text>` : ''}
              </g>
            `;
          }).join('')}
        </svg>
      </div>
    `;
  }

  /**
   * Gráfico de barras analítico para períodos variados com título, unidade, escala Y e meta opcional.
   */
  function renderPeriodBarsChartSVG({
    title = '',
    unit = '',
    series = [],
    goalValue = 0,
    decimals = 0,
    colorMode = 'accent',
    emptyText = 'Sem dados registrados neste período.'
  }) {
    if (!Array.isArray(series) || series.length === 0 || series.every((s) => (Number(s.value) || 0) === 0 && !s.hasData)) {
      return `
        <div style="padding:14px; border-radius:12px; background:var(--bg-input); text-align:center;">
          <p class="card-subtitle">${escapeHtml(emptyText)}</p>
        </div>
      `;
    }

    const width = 340;
    const height = 162;
    const leftPad = 42;
    const rightPad = 12;
    const topY = 22;
    const bottomY = 120;
    const plotW = width - leftPad - rightPad;
    const plotH = bottomY - topY;

    const maxSeries = Math.max(...series.map((d) => Number(d.value) || 0), 0);
    const maxVal = Math.max(maxSeries, Number(goalValue) || 0, 1);
    const count = series.length;
    const barW = Math.max(5, Math.min(28, Math.floor(plotW / count) - 4));
    const gap = (plotW - count * barW) / (count + 1);
    const labelStep = Math.max(1, Math.ceil(count / 7));

    const goalY = goalValue > 0 ? bottomY - Math.round((goalValue / maxVal) * plotH) : null;

    const bars = series.map((d, idx) => {
      const val = Number(d.value) || 0;
      const x = leftPad + gap + idx * (barW + gap);
      const barH = val > 0 ? Math.max(4, Math.round((val / maxVal) * plotH)) : 3;
      const y = bottomY - barH;

      let fill = 'var(--accent)';
      if (val === 0) {
        fill = 'var(--bg-input)';
      } else if (colorMode === 'goal' && goalValue > 0) {
        fill = val >= goalValue ? 'var(--success)' : 'var(--accent)';
      } else if (colorMode === 'consistency') {
        fill = val >= 80 ? 'var(--success)' : val >= 50 ? 'var(--warning)' : 'var(--danger)';
      }

      const showTopVal = count <= 10 && val > 0;
      const topLabel = val >= 1000 && decimals === 0 ? `${(val / 1000).toFixed(1)}k` : formatNum(val, decimals);
      const showXLabel = d.label && (idx === 0 || idx === count - 1 || idx % labelStep === 0);

      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y}" width="${barW}" height="${barH}" rx="${count <= 12 ? 6 : 3}"
            fill="${fill}" opacity="${val > 0 ? '0.92' : '0.45'}" />
          ${showTopVal ? `<text x="${(x + barW / 2).toFixed(1)}" y="${y - 4}" text-anchor="middle" fill="var(--text-secondary)" font-size="8" font-weight="700">${topLabel}</text>` : ''}
          ${showXLabel ? `<text x="${(x + barW / 2).toFixed(1)}" y="138" text-anchor="middle" fill="var(--text-secondary)" font-size="8.5" font-weight="600">${escapeHtml(d.label)}</text>` : ''}
        </g>
      `;
    }).join('');

    const maxScaleLabel = maxVal >= 1000 && decimals === 0 ? `${(maxVal / 1000).toFixed(1)}k` : formatNum(maxVal, decimals);

    return `
      <div>
        ${title ? `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; font-size:0.72rem; color:var(--text-secondary);">
            <span>${escapeHtml(title)}</span>
            ${unit ? `<span>Unidade: <strong>${escapeHtml(unit)}</strong></span>` : ''}
          </div>
        ` : ''}
        <svg viewBox="0 0 ${width} ${height}" width="100%" height="162" role="img" aria-label="${escapeHtml(title || 'Gráfico analítico')}">
          <line x1="${leftPad}" y1="${topY}" x2="${width - rightPad}" y2="${topY}" stroke="var(--border-glass)" stroke-width="0.8" stroke-dasharray="3 3" />
          <line x1="${leftPad}" y1="${bottomY}" x2="${width - rightPad}" y2="${bottomY}" stroke="var(--border-glass)" stroke-width="1" />
          <text x="${leftPad - 5}" y="${topY + 3}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">${maxScaleLabel}</text>
          <text x="${leftPad - 5}" y="${bottomY}" text-anchor="end" fill="var(--text-muted)" font-size="8.5" font-weight="600">0</text>
          ${goalY !== null ? `<line x1="${leftPad}" y1="${goalY}" x2="${width - rightPad}" y2="${goalY}" stroke="var(--warning)" stroke-width="1.2" stroke-dasharray="4 3" />` : ''}
          ${bars}
        </svg>
      </div>
    `;
  }

  window.Atlas.charts = {
    renderVolumeBarChartSVG,
    renderMuscleBarsSVG,
    renderExerciseProgressSVG,
    renderHydrationRingSVG,
    renderHydrationBarChartSVG,
    renderNutritionConsistencyChartSVG,
    renderTimelineLineChartSVG,
    renderPeriodBarsChartSVG
  };
})();
