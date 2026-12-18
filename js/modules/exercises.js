(function () {
  window.Atlas = window.Atlas || {};
  const { getAll, putItem, deleteItem } = window.Atlas.db;

  const MUSCLE_GROUPS = ['Todos', 'Peito', 'Costas', 'Pernas', 'Ombros', 'Bíceps', 'Tríceps', 'Core'];

  async function renderExercisesView(container, { showToast }) {
    let selectedGroup = 'Todos';
    let searchQuery = '';

    container.innerHTML = `
      <div class="glass-surface card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Biblioteca de Exercícios</h2>
            <p id="ex-total-subtitle" class="card-subtitle">Carregando...</p>
          </div>
          <button type="button" id="btn-new-exercise" class="btn btn-primary btn-sm">+ Novo</button>
        </div>

        <div class="form-group" style="margin-bottom:10px;">
          <input id="ex-search" class="input" type="search" placeholder="Buscar exercício..." value="" />
        </div>

        <div id="ex-chips-row" class="chips-row">
          ${MUSCLE_GROUPS.map((g) => `
            <button type="button" class="chip-btn ${selectedGroup === g ? 'active' : ''}" data-group="${g}">${g}</button>
          `).join('')}
        </div>
      </div>

      <div id="ex-list-stack" class="list-stack"></div>
    `;

    async function renderList() {
      const exercises = await getAll('exercises');
      const sub = container.querySelector('#ex-total-subtitle');
      if (sub) sub.textContent = `${exercises.length} exercícios cadastrados offline`;

      const filtered = exercises.filter((ex) => {
        const matchGroup = selectedGroup === 'Todos' || ex.muscleGroup === selectedGroup;
        const norm = (t) => String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const matchQuery = !searchQuery || norm(ex.name).includes(norm(searchQuery)) || norm(ex.muscleGroup).includes(norm(searchQuery));
        return matchGroup && matchQuery;
      });

      const listEl = container.querySelector('#ex-list-stack');
      if (!listEl) return;

      listEl.innerHTML = filtered.length === 0 ? `
        <div class="glass-surface card" style="text-align:center; color:var(--text-secondary);">
          Nenhum exercício encontrado para esse filtro.
        </div>
      ` : filtered.map((ex) => `
        <div class="glass-surface item-row">
          <div>
            <div style="font-weight:700; font-size:0.9rem;">${ex.name}</div>
            <div style="font-size:0.74rem; color:var(--text-secondary); margin-top:2px;">
              ${ex.muscleGroup} • ${ex.equipment || 'Livre'}
              ${ex.isCustom ? ' • <span style="color:var(--accent);">Personalizado</span>' : ''}
            </div>
          </div>
          ${ex.isCustom ? `
            <button type="button" class="btn btn-danger btn-sm" data-del-ex="${ex.id}" title="Remover">Excluir</button>
          ` : `<span class="badge">${ex.muscleGroup}</span>`}
        </div>
      `).join('');

      listEl.querySelectorAll('[data-del-ex]').forEach((btn) => {
        btn.onclick = async () => {
          const removed = exercises.find((e) => e.id === btn.dataset.delEx);
          await deleteItem('exercises', btn.dataset.delEx);
          renderList();
          showToast('Exercício removido', removed ? { label: 'Desfazer', onClick: async () => { await putItem('exercises', removed); renderList(); } } : null);
        };
      });
    }

    container.querySelector('#ex-search').oninput = (e) => {
      searchQuery = e.target.value;
      renderList();
    };

    container.querySelectorAll('[data-group]').forEach((btn) => {
      btn.onclick = () => {
        selectedGroup = btn.dataset.group;
        container.querySelectorAll('[data-group]').forEach((b) =>
          b.classList.toggle('active', b.dataset.group === selectedGroup)
        );
        renderList();
      };
    });

    container.querySelector('#btn-new-exercise').onclick = () =>
      openCreateExerciseModal(renderList, showToast);

    await renderList();
  }

  function openCreateExerciseModal(onCreated, showToast) {
    const backdrop = document.getElementById('modal-backdrop');
    const modal = document.getElementById('modal-content');

    modal.innerHTML = `
      <div class="card-header">
        <h2 class="card-title">Novo Exercício Personalizado</h2>
        <button type="button" id="close-ex-modal" class="icon-btn glass-btn">✕</button>
      </div>
      <form id="form-new-ex">
        <div class="form-group">
          <label class="form-label">Nome do Exercício</label>
          <input name="name" class="input" required placeholder="Ex: Remada Cavalinho" />
        </div>
        <div class="form-group">
          <label class="form-label">Grupo Muscular</label>
          <select name="muscleGroup" class="select">
            ${MUSCLE_GROUPS.filter((g) => g !== 'Todos').map((g) => `<option value="${g}">${g}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Equipamento</label>
          <input name="equipment" class="input" placeholder="Ex: Barra, Halteres, Máquina, Polia" value="Halteres" />
        </div>
        <button type="submit" class="btn btn-primary btn-block">Salvar Exercício</button>
      </form>
    `;

    backdrop.classList.remove('hidden');
    modal.querySelector('#close-ex-modal').onclick = () => backdrop.classList.add('hidden');
    backdrop.onclick = (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    };

    modal.querySelector('#form-new-ex').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const item = {
        id: 'ex-custom-' + Date.now(),
        name: String(fd.get('name') || '').trim(),
        muscleGroup: String(fd.get('muscleGroup') || 'Geral'),
        equipment: String(fd.get('equipment') || '').trim() || 'Livre',
        isCustom: true
      };
      if (!item.name) return;
      await putItem('exercises', item);
      backdrop.classList.add('hidden');
      showToast('Exercício adicionado à biblioteca!');
      onCreated();
    };
  }

  window.Atlas.exercises = { renderExercisesView };
})();
