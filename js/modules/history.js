(function () {
  window.Atlas = window.Atlas || {};
  const { getAll, deleteItem } = window.Atlas.db;

  async function renderHistoryView(container, { showToast }) {
    async function render() {
      const sessions = (await getAll('sessions')).sort((a, b) => new Date(b.date) - new Date(a.date));

      container.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:0;">
            <div>
              <h2 class="card-title">Histórico de Treinos</h2>
              <p class="card-subtitle">${sessions.length} sessões registradas no dispositivo</p>
            </div>
          </div>
        </div>

        ${sessions.length === 0 ? `
          <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
            Nenhum treino concluído ainda.
          </div>
        ` : `
          <div class="list-stack">
            ${sessions.map((s) => {
              const dt = new Date(s.date);
              const dateStr = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
              const mins = Math.max(1, Math.round((s.durationSec || 0) / 60));
              return `
                <div class="glass-surface card">
                  <div class="card-header">
                    <div>
                      <span class="card-subtitle">${dateStr} • ${mins} min</span>
                      <h3 class="card-title">${s.routineName}</h3>
                    </div>
                    <button type="button" class="btn btn-danger btn-sm" data-del-ses="${s.id}" title="Excluir sessão">✕</button>
                  </div>

                  <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
                    <span class="badge">Volume: ${(s.totalVolume || 0).toLocaleString('pt-BR')} kg</span>
                    <span class="badge">${s.setsCompleted || 0} séries</span>
                  </div>

                  <div style="display:flex; flex-direction:column; gap:6px;">
                    ${(s.items || []).map((item) => {
                      const topSet = item.sets.reduce((best, cur) => (cur.weight > best.weight ? cur : best), { weight: 0, reps: 0 });
                      return `
                        <div style="display:flex; justify-content:space-between; font-size:0.79rem; padding:6px 10px; border-radius:10px; background:var(--bg-input);">
                          <span>${item.exerciseName} (${item.sets.length}×)</span>
                          <strong style="color:var(--accent);">Top: ${topSet.weight}kg × ${topSet.reps}</strong>
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      `;

      container.querySelectorAll('[data-del-ses]').forEach((btn) => {
        btn.onclick = async () => {
          const { getById, putItem } = window.Atlas.db;
          const removed = await getById('sessions', btn.dataset.delSes);
          await deleteItem('sessions', btn.dataset.delSes);
          render();
          showToast('Registro excluído', removed ? { label: 'Desfazer', onClick: async () => { await putItem('sessions', removed); render(); } } : null);
        };
      });
    }

    await render();
  }

  window.Atlas.history = { renderHistoryView };
})();
