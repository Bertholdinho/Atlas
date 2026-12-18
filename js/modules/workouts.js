(function () {
  window.Atlas = window.Atlas || {};
  const { getAll, putItem, deleteItem } = window.Atlas.db;

  // Modelo do split do Lucas: pernas+ombros / peito / costas / descanso / pernas+ombros / upper.
  const ROUTINE_TEMPLATE = [
    { templateId: 'tpl-seg-pernas', name: 'Segunda — Pernas + Ombros', tag: 'Pernas', weekdays: [1], items: [
      ['Agachamento livre', 4, '6-10', 120], ['Leg press 45°', 3, '10-12', 90],
      ['Cadeira extensora', 3, '12-15', 60], ['Mesa flexora', 3, '10-12', 60],
      ['Elevação de panturrilhas', 4, '12-15', 45], ['Elevação lateral', 3, '12-15', 45]] },
    { templateId: 'tpl-ter-peito', name: 'Terça — Peito', tag: 'Peito', weekdays: [2], items: [
      ['Supino reto com barra', 4, '6-10', 120], ['Supino inclinado com halteres', 3, '8-12', 90],
      ['Crossover na polia', 3, '12-15', 60], ['Flexão de braços', 2, 'até a falha', 60],
      ['Tríceps na polia', 3, '10-12', 60]] },
    { templateId: 'tpl-qua-costas', name: 'Quarta — Costas', tag: 'Costas', weekdays: [3], items: [
      ['Puxada frontal', 4, '8-12', 90], ['Remada baixa', 3, '10-12', 90],
      ['Remada unilateral com halter', 3, '10-12', 60], ['Face pull', 2, '15', 45],
      ['Rosca direta com barra', 3, '10-12', 60]] },
    { templateId: 'tpl-sex-pernas', name: 'Sexta — Pernas + Ombros', tag: 'Pernas', weekdays: [5], items: [
      ['Leg press 45°', 4, '8-12', 120], ['Stiff com halteres', 3, '8-12', 90],
      ['Afundo com halteres', 3, '10', 60], ['Mesa flexora', 3, '10-12', 60],
      ['Elevação de panturrilhas', 4, '12-15', 45], ['Desenvolvimento com halteres', 3, '8-12', 60]] },
    { templateId: 'tpl-sab-upper', name: 'Sábado — Upper', tag: 'Upper', weekdays: [6], items: [
      ['Supino inclinado com halteres', 3, '8-12', 90], ['Puxada frontal', 3, '8-12', 90],
      ['Desenvolvimento com halteres', 3, '8-12', 60], ['Remada baixa', 3, '10-12', 60],
      ['Rosca martelo', 2, '10-12', 45], ['Tríceps testa', 2, '10-12', 45]] }
  ];
  async function applyRoutineTemplate(exercises) {
    const existing = await getAll('routines');
    const existingIds = new Set(existing.map((r) => r.templateId).filter(Boolean));
    const byName = Object.fromEntries(exercises.map((e) => [e.name, e.id]));
    let added = 0;
    for (const tpl of ROUTINE_TEMPLATE) {
      if (existingIds.has(tpl.templateId)) continue;
      const items = tpl.items.filter(([name]) => byName[name]).map(([name, sets, repsRange, restSec]) => ({
        exerciseId: byName[name], sets, repsRange, restSec
      }));
      if (!items.length) continue;
      await putItem('routines', {
        id: 'rt-' + tpl.templateId, templateId: tpl.templateId, name: tpl.name,
        tag: tpl.tag, weekdays: tpl.weekdays, exercises: items
      });
      added += 1;
    }
    return added;
  }
  const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  async function renderWorkoutsView(container, { router, startSession, showToast }) {
    async function render() {
      const [routines, exercises] = await Promise.all([getAll('routines'), getAll('exercises')]);
      const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));

      container.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header" style="margin-bottom:0;">
            <div>
              <h2 class="card-title">Suas Fichas de Treino</h2>
              <p class="card-subtitle">Crie, edite e inicie sessões com timer</p>
            </div>
            <button type="button" id="btn-new-routine" class="btn btn-primary btn-sm">+ Nova Ficha</button>
          </div>
          <button type="button" id="btn-apply-routine-template" class="btn btn-secondary btn-block" style="margin-top:12px;">Usar modelo 5 dias (meu split)</button>
          <p class="card-subtitle" style="margin-top:6px;">Seg pernas+ombros • Ter peito • Qua costas • Qui descanso • Sex pernas+ombros • Sáb upper • Dom descanso. Tudo editável.</p>
        </div>

        <div class="list-stack">
          ${routines.length === 0 ? `
            <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
              Nenhuma ficha criada. Use o modelo 5 dias acima ou clique em "+ Nova Ficha".
            </div>
          ` : routines.map((rt) => `
            <div class="glass-surface card">
              <div class="card-header">
                <div>
                  <span class="badge" style="margin-bottom:6px;">${rt.tag || 'Treino'}</span>
                  ${Array.isArray(rt.weekdays) && rt.weekdays.length ? `<span class="badge ${rt.weekdays.includes(new Date().getDay()) ? 'badge-success' : 'badge-muted'}" style="margin-bottom:6px;">${rt.weekdays.includes(new Date().getDay()) ? 'Hoje • ' : ''}${rt.weekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')}</span>` : ''}
                  <h3 class="card-title">${rt.name}</h3>
                  <p class="card-subtitle">${rt.exercises.length} exercícios configurados</p>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-sm" data-edit-rt="${rt.id}">Editar</button>
                  <button type="button" class="btn btn-danger btn-sm" data-del-rt="${rt.id}">✕</button>
                </div>
              </div>

              <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:14px;">
                ${rt.exercises.map((item) => {
                  const ex = exMap[item.exerciseId];
                  return `
                    <div style="display:flex; justify-content:space-between; font-size:0.8rem; padding:6px 10px; border-radius:10px; background:var(--bg-input);">
                      <span>${ex ? ex.name : 'Exercício'}</span>
                      <span style="color:var(--text-secondary); font-weight:600;">${item.sets}×${item.repsRange} • ${item.restSec}s</span>
                    </div>
                  `;
                }).join('')}
              </div>

              <button type="button" class="btn btn-primary btn-block" data-start-rt="${rt.id}">
                ▶ Iniciar Treino
              </button>
            </div>
          `).join('')}
        </div>
      `;

      container.querySelector('#btn-new-routine').onclick = () =>
        openRoutineEditorModal(null, exercises, render, showToast);

      container.querySelector('#btn-apply-routine-template').onclick = async () => {
        const added = await applyRoutineTemplate(exercises);
        showToast(added ? `Modelo aplicado: ${added} fichas criadas` : 'Modelo já estava aplicado');
        render();
      };

      container.querySelectorAll('[data-edit-rt]').forEach((btn) => {
        btn.onclick = () => {
          const rt = routines.find((r) => r.id === btn.dataset.editRt);
          openRoutineEditorModal(rt, exercises, render, showToast);
        };
      });

      container.querySelectorAll('[data-del-rt]').forEach((btn) => {
        btn.onclick = async () => {
          const removed = routines.find((r) => r.id === btn.dataset.delRt);
          await deleteItem('routines', btn.dataset.delRt);
          render();
          showToast('Ficha excluída', removed ? { label: 'Desfazer', onClick: async () => { await putItem('routines', removed); render(); } } : null);
        };
      });

      container.querySelectorAll('[data-start-rt]').forEach((btn) => {
        btn.onclick = async () => {
          await startSession(btn.dataset.startRt);
          router.navigate('session');
        };
      });
    }

    await render();
  }

  function openRoutineEditorModal(routine, exercises, onSaved, showToast) {
    const backdrop = document.getElementById('modal-backdrop');
    const modal = document.getElementById('modal-content');

    const draft = routine
      ? JSON.parse(JSON.stringify(routine))
      : {
          id: 'rt-' + Date.now(),
          name: '',
          tag: 'Hipertrofia',
          exercises: exercises.length
            ? [{ exerciseId: exercises[0].id, sets: 3, repsRange: '8-12', restSec: 90 }]
            : []
        };

    function drawModal() {
      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">${routine ? 'Editar Ficha' : 'Nova Ficha de Treino'}</h2>
          <button type="button" id="close-rt-modal" class="icon-btn glass-btn">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label">Nome da Ficha</label>
          <input id="rt-name" class="input" placeholder="Ex: Upper A — Força" value="${draft.name}" />
        </div>

        <div class="form-group">
          <label class="form-label">Foco / Categoria</label>
          <input id="rt-tag" class="input" placeholder="Ex: Hipertrofia, Push/Pull/Legs" value="${draft.tag}" />
        </div>

        <div class="card-header" style="margin-top:10px;">
          <span class="form-label">Exercícios da Ficha</span>
          <button type="button" id="btn-add-rt-ex" class="btn btn-secondary btn-sm">+ Adicionar</button>
        </div>

        <div id="rt-ex-list" class="list-stack" style="margin-bottom:14px;">
          ${draft.exercises.map((item, idx) => `
            <div class="glass-surface" style="padding:10px;">
              <div style="display:flex; gap:6px; margin-bottom:8px;">
                <select class="select" data-idx="${idx}" data-field="exerciseId">
                  ${exercises.map((ex) => `
                    <option value="${ex.id}" ${ex.id === item.exerciseId ? 'selected' : ''}>${ex.name} (${ex.muscleGroup})</option>
                  `).join('')}
                </select>
                <button type="button" class="btn btn-danger btn-sm" data-rem-idx="${idx}">✕</button>
              </div>
              <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
                <div>
                  <label class="form-label">Séries</label>
                  <input type="number" inputmode="decimal" min="1" max="12" class="input" data-idx="${idx}" data-field="sets" value="${item.sets}" />
                </div>
                <div>
                  <label class="form-label">Reps</label>
                  <input type="text" class="input" data-idx="${idx}" data-field="repsRange" value="${item.repsRange}" />
                </div>
                <div>
                  <label class="form-label">Descanso (s)</label>
                  <input type="number" inputmode="decimal" min="15" max="300" step="15" class="input" data-idx="${idx}" data-field="restSec" value="${item.restSec}" />
                </div>
              </div>
            </div>
          `).join('')}
        </div>

        <button type="button" id="btn-save-rt" class="btn btn-primary btn-block">Salvar Ficha</button>
      `;

      modal.querySelector('#close-rt-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelector('#rt-name').oninput = (e) => { draft.name = e.target.value; };
      modal.querySelector('#rt-tag').oninput = (e) => { draft.tag = e.target.value; };

      modal.querySelector('#btn-add-rt-ex').onclick = () => {
        if (!exercises.length) return;
        draft.exercises.push({ exerciseId: exercises[0].id, sets: 3, repsRange: '8-12', restSec: 90 });
        drawModal();
      };

      modal.querySelectorAll('[data-rem-idx]').forEach((btn) => {
        btn.onclick = () => {
          draft.exercises.splice(Number(btn.dataset.remIdx), 1);
          drawModal();
        };
      });

      modal.querySelectorAll('[data-field]').forEach((el) => {
        const handler = (e) => {
          const idx = Number(el.dataset.idx);
          const field = el.dataset.field;
          draft.exercises[idx][field] =
            field === 'sets' || field === 'restSec' ? (Number(e.target.value) || 1) : e.target.value;
        };
        el.oninput = handler;
        el.onchange = handler;
      });

      modal.querySelector('#btn-save-rt').onclick = async () => {
        if (!draft.name.trim()) {
          showToast('Informe o nome da ficha');
          return;
        }
        if (!draft.exercises.length) {
          showToast('Adicione pelo menos 1 exercício');
          return;
        }
        await putItem('routines', draft);
        backdrop.classList.add('hidden');
        showToast('Ficha salva com sucesso!');
        onSaved();
      };
    }

    backdrop.classList.remove('hidden');
    drawModal();
  }

  window.Atlas.workouts = { renderWorkoutsView, applyRoutineTemplate, ROUTINE_TEMPLATE };
})();
