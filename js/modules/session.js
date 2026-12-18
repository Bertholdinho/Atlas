(function () {
  window.Atlas = window.Atlas || {};
  const { getById, getAll, putItem } = window.Atlas.db;

  const DRAFT_KEY = 'atlas_active_session_v1';
  function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}
  function buzz(pattern){ try { if (navigator.vibrate) navigator.vibrate(pattern); } catch(_){} }
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function playChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (_) {}
  }

  class SessionController {
    constructor({ showToast, onSessionStateChange }) {
      this.showToast = showToast;
      this.onSessionStateChange = onSessionStateChange;
      this.activeSession = null;
      this.elapsedTimer = null;
      this.restTimer = null;
      this.restRemaining = 0;
      this.restEndsAt = null;
    }
    _saveDraft() {
      try {
        if (this.activeSession) localStorage.setItem(DRAFT_KEY, JSON.stringify(this.activeSession));
        else localStorage.removeItem(DRAFT_KEY);
      } catch (_) {}
    }
    restoreDraft() {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return false;
        const draft = JSON.parse(raw);
        if (!draft || !Array.isArray(draft.items) || !draft.items.length) return false;
        // Rascunho velho demais (>12h) não é treino em andamento.
        if (Date.now() - (draft.startedAt || 0) > 12 * 3600 * 1000) { localStorage.removeItem(DRAFT_KEY); return false; }
        this.activeSession = draft;
        this.activeSession.elapsedSec = Math.floor((Date.now() - draft.startedAt) / 1000);
        this._startElapsedClock();
        this.onSessionStateChange(true, this.getContext());
        return true;
      } catch (_) { return false; }
    }

    hasActive() {
      return Boolean(this.activeSession);
    }

    getContext() {
      if (!this.activeSession) return null;
      const item = this.activeSession.items.find((entry) => entry.sets.some((set) => !set.done)) || this.activeSession.items[0];
      if (!item) return null;
      const currentSet = Math.min(item.sets.findIndex((set) => !set.done) + 1 || item.sets.length, item.sets.length);
      return {
        title: item.exerciseName,
        detail: `${this.activeSession.routineName} · Série ${currentSet}/${item.sets.length}`,
        time: formatTime(this.activeSession.elapsedSec)
      };
    }

    async start(routineId) {
      if (this.activeSession) {
        const ok = window.confirm(`Você já tem um treino em andamento (${this.activeSession.routineName}). Descartar e começar outro?`);
        if (!ok) return false;
        this.cancel(false);
      }
      const [routine, exercises, pastSessions] = await Promise.all([
        getById('routines', routineId),
        getAll('exercises'),
        getAll('sessions')
      ]);
      if (!routine) return;

      const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));
      const sortedPast = pastSessions.sort((a, b) => new Date(b.date) - new Date(a.date));

      const findLastPerformance = (exerciseId) => {
        for (const s of sortedPast) {
          const found = (s.items || []).find((i) => i.exerciseId === exerciseId);
          if (found && found.sets && found.sets.length) return found.sets;
        }
        return [];
      };

      this.activeSession = {
        id: 'ses-' + Date.now(),
        routineId: routine.id,
        routineName: routine.name,
        startedAt: Date.now(),
        elapsedSec: 0,
        items: routine.exercises.map((item) => {
          const ex = exMap[item.exerciseId] || { name: 'Exercício', muscleGroup: 'Geral' };
          const prevSets = findLastPerformance(item.exerciseId);
          const sets = Array.from({ length: item.sets }, (_, i) => ({
            weight: prevSets[i] ? prevSets[i].weight : 0,
            reps: prevSets[i] ? prevSets[i].reps : 10,
            prevText: prevSets[i] ? `${prevSets[i].weight}kg×${prevSets[i].reps}` : '—',
            done: false
          }));
          return {
            exerciseId: item.exerciseId,
            exerciseName: ex.name,
            muscleGroup: ex.muscleGroup,
            repsRange: item.repsRange || item.reps || '',
            restSec: item.restSec || 90,
            sets
          };
        })
      };

      this._saveDraft();
      this._startElapsedClock();
      this.onSessionStateChange(true);
      this.showToast(`Treino iniciado: ${routine.name}`);
      return true;
    }

    _startElapsedClock() {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = setInterval(() => {
        if (!this.activeSession) return;
        this.activeSession.elapsedSec = Math.floor((Date.now() - this.activeSession.startedAt) / 1000);
        const pillTimer = document.getElementById('pill-timer');
        const viewTimer = document.getElementById('session-elapsed-label');
        const formatted = formatTime(this.activeSession.elapsedSec);
        if (pillTimer) pillTimer.textContent = formatted;
        if (viewTimer) viewTimer.textContent = formatted;
        this.onSessionStateChange(true, this.getContext());
      }, 1000);
    }

    startRest(seconds) {
      clearInterval(this.restTimer);
      this.restEndsAt = Date.now() + Math.max(5, seconds) * 1000;
      const bar = document.getElementById('rest-timer-bar');
      const display = document.getElementById('rest-countdown');
      if (bar) bar.classList.remove('hidden');
      const tick = () => {
        this.restRemaining = Math.max(0, Math.round((this.restEndsAt - Date.now()) / 1000));
        if (display) display.textContent = formatTime(this.restRemaining);
        if (this.restRemaining <= 0) this.stopRest(true);
      };
      tick();
      this.restTimer = setInterval(tick, 250);
    }

    adjustRest(delta) {
      if (!this.restEndsAt) return;
      this.restEndsAt = Math.max(Date.now(), this.restEndsAt + delta * 1000);
      this.restRemaining = Math.max(0, Math.round((this.restEndsAt - Date.now()) / 1000));
      const display = document.getElementById('rest-countdown');
      if (display) display.textContent = formatTime(this.restRemaining);
      if (this.restRemaining === 0) this.stopRest(false);
    }

    stopRest(notify) {
      clearInterval(this.restTimer);
      this.restRemaining = 0;
      this.restEndsAt = null;
      const bar = document.getElementById('rest-timer-bar');
      if (bar) bar.classList.add('hidden');
      if (notify) {
        this.showToast('Descanso concluído! Próxima série.');
        buzz([180, 80, 180]);
        playChime();
      }
    }

    computeStats() {
      if (!this.activeSession) return { totalVolume: 0, setsCompleted: 0 };
      let totalVolume = 0;
      let setsCompleted = 0;
      for (const item of this.activeSession.items) {
        for (const s of item.sets) {
          if (s.done) {
            setsCompleted += 1;
            totalVolume += (Number(s.weight) || 0) * (Number(s.reps) || 0);
          }
        }
      }
      return { totalVolume, setsCompleted };
    }

    async finish(router) {
      if (!this.activeSession) return;
      const { totalVolume, setsCompleted } = this.computeStats();
      if (setsCompleted === 0) {
        this.showToast('Marque pelo menos 1 série concluída (✓) antes de salvar');
        return;
      }

      const record = {
        id: this.activeSession.id,
        routineId: this.activeSession.routineId,
        routineName: this.activeSession.routineName,
        date: new Date().toISOString(),
        durationSec: this.activeSession.elapsedSec || 60,
        totalVolume,
        setsCompleted,
        items: this.activeSession.items.map((item) => ({
          exerciseId: item.exerciseId,
          exerciseName: item.exerciseName,
          muscleGroup: item.muscleGroup,
          sets: item.sets.filter((s) => s.done).map((s) => ({
            weight: Number(s.weight) || 0,
            reps: Number(s.reps) || 0,
            done: true
          }))
        })).filter((i) => i.sets.length > 0)
      };

      await putItem('sessions', record);
      buzz([60, 40, 120]);
      this.cancel(false);
      this.showToast(`Treino salvo! Volume: ${totalVolume.toLocaleString('pt-BR')} kg`);
      router.navigate('history');
    }

    cancel(notify) {
      clearInterval(this.elapsedTimer);
      this.stopRest(false);
      this.activeSession = null;
      this._saveDraft();
      this.onSessionStateChange(false);
      if (notify) this.showToast('Sessão descartada');
    }

    async openAddExerciseToSessionModal(onAdded) {
      const exercises = await getAll('exercises');
      const backdrop = document.getElementById('modal-backdrop');
      const modal = document.getElementById('modal-content');

      modal.innerHTML = `
        <div class="card-header">
          <h2 class="card-title">Adicionar Exercício à Sessão</h2>
          <button type="button" id="close-ses-ex-modal" class="icon-btn glass-btn">✕</button>
        </div>
        <div class="form-group">
          <label class="form-label">Escolha o exercício</label>
          <select id="ses-add-ex-select" class="select">
            ${exercises.map((ex) => `<option value="${ex.id}">${ex.name} (${ex.muscleGroup})</option>`).join('')}
          </select>
        </div>
        <button type="button" id="btn-confirm-ses-ex" class="btn btn-primary btn-block">Adicionar ao Treino</button>
      `;

      backdrop.classList.remove('hidden');
      modal.querySelector('#close-ses-ex-modal').onclick = () => backdrop.classList.add('hidden');
      backdrop.onclick = (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      };

      modal.querySelector('#btn-confirm-ses-ex').onclick = () => {
        const exId = modal.querySelector('#ses-add-ex-select').value;
        const ex = exercises.find((e) => e.id === exId);
        if (ex && this.activeSession) {
          this.activeSession.items.push({
            exerciseId: ex.id,
            exerciseName: ex.name,
            muscleGroup: ex.muscleGroup,
            restSec: 90,
            sets: [
              { weight: 0, reps: 10, prevText: '—', done: false },
              { weight: 0, reps: 10, prevText: '—', done: false },
              { weight: 0, reps: 10, prevText: '—', done: false }
            ]
          });
          backdrop.classList.add('hidden');
          this._saveDraft();
          this.showToast(`${ex.name} adicionado!`);
          onAdded();
        }
      };
    }

    render(container, { router }) {
      if (!this.activeSession) {
        container.innerHTML = `
          <div class="glass-surface card" style="text-align:center; padding:28px 16px;">
            <h2 class="card-title" style="margin-bottom:6px;">Nenhum treino ativo</h2>
            <p class="card-subtitle" style="margin-bottom:16px;">Escolha uma ficha para iniciar a execução com registro de cargas e timer.</p>
            <button type="button" id="btn-go-workouts" class="btn btn-primary">Ir para Fichas</button>
          </div>
        `;
        container.querySelector('#btn-go-workouts').onclick = () => router.navigate('workouts');
        return;
      }

      const stats = this.computeStats();

      container.innerHTML = `
        <div class="glass-surface card">
          <div class="card-header">
            <div>
              <span class="badge">Em andamento</span>
              <h2 class="card-title" style="margin-top:6px;">${esc(this.activeSession.routineName)}</h2>
            </div>
            <button type="button" id="btn-cancel-session" class="btn btn-danger btn-sm">Descartar</button>
          </div>

          <div class="kpi-grid">
            <div class="glass-surface kpi-box">
              <span id="session-elapsed-label" class="kpi-value">${formatTime(this.activeSession.elapsedSec)}</span>
              <span class="kpi-label">Duração</span>
            </div>
            <div class="glass-surface kpi-box">
              <span id="session-vol-label" class="kpi-value">${stats.totalVolume.toLocaleString('pt-BR')}</span>
              <span class="kpi-label">Volume (kg)</span>
            </div>
            <div class="glass-surface kpi-box">
              <span id="session-sets-label" class="kpi-value">${stats.setsCompleted}</span>
              <span class="kpi-label">Séries</span>
            </div>
          </div>
        </div>

        <div class="list-stack">
          ${this.activeSession.items.map((item, exIdx) => `
            <div class="glass-surface card">
              <div class="card-header" style="margin-bottom:6px;">
                <div>
                  <h3 class="card-title">${esc(item.exerciseName)}</h3>
                  <span class="card-subtitle">${esc(item.muscleGroup)}${item.repsRange ? ` • Meta ${esc(item.repsRange)} reps` : ''} • Descanso ${item.restSec}s</span>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-add-set="${exIdx}">+ Série</button>
              </div>

              <div class="set-grid">
                <span class="set-grid-head">#</span>
                <span class="set-grid-head">Anterior</span>
                <span class="set-grid-head">Carga (kg)</span>
                <span class="set-grid-head">Reps</span>
                <span class="set-grid-head">OK</span>
              </div>

              ${item.sets.map((s, setIdx) => `
                <div class="set-grid">
                  <span class="set-num">${setIdx + 1}</span>
                  <span class="set-prev">${s.prevText}</span>
                  <input type="number" step="0.5" min="0" class="input set-input" data-ex="${exIdx}" data-set="${setIdx}" data-key="weight" inputmode="decimal" aria-label="Carga em kg" value="${s.weight}" />
                  <input type="number" min="0" class="input set-input" data-ex="${exIdx}" data-set="${setIdx}" data-key="reps" inputmode="numeric" aria-label="Repetições" value="${s.reps}" />
                  <button type="button" class="set-check ${s.done ? 'done' : ''}" data-toggle-set="${exIdx}:${setIdx}">✓</button>
                </div>
              `).join('')}
            </div>
          `).join('')}
        </div>

        <button type="button" id="btn-add-extra-ex" class="btn btn-secondary btn-block">
          + Adicionar Exercício Avulso
        </button>

        <button type="button" id="btn-finish-session" class="btn btn-primary btn-block" style="padding:14px;">
          Concluir & Salvar Treino
        </button>
      `;

      container.querySelectorAll('[data-key]').forEach((inp) => {
        inp.oninput = () => {
          const exIdx = Number(inp.dataset.ex);
          const setIdx = Number(inp.dataset.set);
          this.activeSession.items[exIdx].sets[setIdx][inp.dataset.key] = Math.max(0, Number(inp.value) || 0);
          this._saveDraft();
          this._refreshLiveKpis();
        };
      });

      container.querySelectorAll('[data-toggle-set]').forEach((btn) => {
        btn.onclick = () => {
          const [exIdx, setIdx] = btn.dataset.toggleSet.split(':').map(Number);
          const item = this.activeSession.items[exIdx];
          const set = item.sets[setIdx];
          set.done = !set.done;
          this._saveDraft();
          if (set.done) {
            buzz(35);
            const isLastSet = this.activeSession.items.every((it) => it.sets.every((st) => st.done));
            if (!isLastSet) this.startRest(item.restSec);
          } else {
            this.stopRest(false);
          }
          const scrollY = window.scrollY;
          this.render(container, { router });
          window.scrollTo(0, scrollY);
        };
      });

      container.querySelectorAll('[data-add-set]').forEach((btn) => {
        btn.onclick = () => {
          const exIdx = Number(btn.dataset.addSet);
          const sets = this.activeSession.items[exIdx].sets;
          const last = sets[sets.length - 1] || { weight: 0, reps: 10 };
          sets.push({ weight: last.weight, reps: last.reps, prevText: '—', done: false });
          this._saveDraft();
          this.render(container, { router });
        };
      });

      container.querySelector('#btn-add-extra-ex').onclick = () =>
        this.openAddExerciseToSessionModal(() => this.render(container, { router }));

      container.querySelector('#btn-finish-session').onclick = () => this.finish(router);
      container.querySelector('#btn-cancel-session').onclick = () => {
        if (!window.confirm('Descartar este treino? As séries marcadas serão perdidas.')) return;
        this.cancel(true);
        router.navigate('workouts');
      };
    }

    _refreshLiveKpis() {
      const stats = this.computeStats();
      const vol = document.getElementById('session-vol-label');
      const sets = document.getElementById('session-sets-label');
      if (vol) vol.textContent = stats.totalVolume.toLocaleString('pt-BR');
      if (sets) sets.textContent = stats.setsCompleted;
    }
  }

  window.Atlas.session = { SessionController, formatTime };
})();
