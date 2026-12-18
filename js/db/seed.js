(function () {
  window.Atlas = window.Atlas || {};
  const {
    getAll,
    putItem,
    deleteItem,
    getSetting,
    setSetting
  } = window.Atlas.db;

  const DEFAULT_MEASUREMENT_TYPES = [
    { id: 'mtype-bracos', name: 'Braços', unit: 'cm', isCustom: false, order: 1 },
    { id: 'mtype-antebracos', name: 'Antebraços', unit: 'cm', isCustom: false, order: 2 },
    { id: 'mtype-peito', name: 'Peito', unit: 'cm', isCustom: false, order: 3 },
    { id: 'mtype-cintura', name: 'Cintura', unit: 'cm', isCustom: false, order: 4 },
    { id: 'mtype-abdomen', name: 'Abdômen', unit: 'cm', isCustom: false, order: 5 },
    { id: 'mtype-quadril', name: 'Quadril', unit: 'cm', isCustom: false, order: 6 },
    { id: 'mtype-coxas', name: 'Coxas', unit: 'cm', isCustom: false, order: 7 },
    { id: 'mtype-panturrilhas', name: 'Panturrilhas', unit: 'cm', isCustom: false, order: 8 }
  ];

  const DEFAULT_EXERCISES = [
    ['Supino reto com barra', 'Peito', 'Barra'],
    ['Supino inclinado com halteres', 'Peito', 'Halteres'],
    ['Supino declinado com barra', 'Peito', 'Barra'],
    ['Crucifixo com halteres', 'Peito', 'Halteres'],
    ['Crossover na polia', 'Peito', 'Polia'],
    ['Flexão de braços', 'Peito', 'Peso corporal'],
    ['Puxada frontal', 'Costas', 'Polia'],
    ['Remada baixa', 'Costas', 'Polia'],
    ['Remada curvada com barra', 'Costas', 'Barra'],
    ['Remada unilateral com halter', 'Costas', 'Halteres'],
    ['Barra fixa', 'Costas', 'Peso corporal'],
    ['Levantamento terra', 'Costas', 'Barra'],
    ['Agachamento livre', 'Pernas', 'Barra'],
    ['Leg press 45°', 'Pernas', 'Máquina'],
    ['Cadeira extensora', 'Pernas', 'Máquina'],
    ['Mesa flexora', 'Pernas', 'Máquina'],
    ['Stiff com halteres', 'Pernas', 'Halteres'],
    ['Afundo com halteres', 'Pernas', 'Halteres'],
    ['Elevação de panturrilhas', 'Pernas', 'Máquina'],
    ['Desenvolvimento com halteres', 'Ombros', 'Halteres'],
    ['Desenvolvimento militar', 'Ombros', 'Barra'],
    ['Elevação lateral', 'Ombros', 'Halteres'],
    ['Elevação frontal', 'Ombros', 'Halteres'],
    ['Face pull', 'Ombros', 'Polia'],
    ['Rosca direta com barra', 'Bíceps', 'Barra'],
    ['Rosca alternada com halteres', 'Bíceps', 'Halteres'],
    ['Rosca martelo', 'Bíceps', 'Halteres'],
    ['Tríceps na polia', 'Tríceps', 'Polia'],
    ['Tríceps testa', 'Tríceps', 'Barra'],
    ['Tríceps francês com halter', 'Tríceps', 'Halteres'],
    ['Mergulho entre bancos', 'Tríceps', 'Peso corporal'],
    ['Prancha', 'Core', 'Peso corporal'],
    ['Abdominal crunch', 'Core', 'Peso corporal'],
    ['Elevação de pernas', 'Core', 'Peso corporal']
  ].map(([name, muscleGroup, equipment], index) => ({
    id: `ex-default-${String(index + 1).padStart(2, '0')}`,
    name,
    muscleGroup,
    equipment,
    isCustom: false
  }));

  const USER_DATA_STORES = [
    'exercises',
    'routines',
    'sessions',
    'meal_plans',
    'meal_logs',
    'hydration_logs',
    'body_weights',
    'body_measurements',
    'progress_photos'
  ];

  const DEFAULT_WIDGETS = {
    bodyEvolution: true,
    kpis: true,
    quickStart: true,
    weeklyChart: true,
    recentPRs: true,
    nutritionToday: true,
    hydrationToday: true
  };

  async function clearStore(storeName) {
    const rows = await getAll(storeName);
    for (const row of rows) {
      if (row && row.id !== undefined) await deleteItem(storeName, row.id);
    }
  }

  async function clearLegacySettings() {
    const keepKeys = new Set([
      'user_profile',
      'auth_session',
      'onboarding_completed',
      'user_goals',
      'user_preferences'
    ]);
    const settings = await getAll('settings');
    for (const setting of settings) {
      if (setting && setting.key && !keepKeys.has(setting.key)) {
        await deleteItem('settings', setting.key);
      }
    }
  }

  async function ensureMeasurementTypes() {
    await clearStore('body_measurement_types');
    for (const type of DEFAULT_MEASUREMENT_TYPES) {
      await putItem('body_measurement_types', {
        ...type,
        createdAt: new Date().toISOString()
      });
    }
  }

  async function ensureDefaultExercises() {
    const existing = await getAll('exercises');
    const existingIds = new Set(existing.map((exercise) => exercise.id));
    for (const exercise of DEFAULT_EXERCISES) {
      if (!existingIds.has(exercise.id)) await putItem('exercises', exercise);
    }
  }

  async function ensureSeeded() {
    const cleanVersion = await getSetting('atlas_clean_start_v3', false);
    if (!cleanVersion) {
      // v6: flag ausente NÃO apaga dados. Se já existe qualquer registro do
      // usuário (restauração, settings limpas etc.), só marca a flag e segue.
      let hasUserData = false;
      for (const storeName of USER_DATA_STORES) {
        const rows = await getAll(storeName).catch(() => []);
        if (rows && rows.length) { hasUserData = true; break; }
      }
      if (hasUserData) {
        await setSetting('atlas_clean_start_v3', true);
        const currentTypes = await getAll('body_measurement_types');
        if (currentTypes.length === 0) await ensureMeasurementTypes();
        await ensureDefaultExercises();
        return;
      }
      await clearLegacySettings();
      await ensureMeasurementTypes();
      await ensureDefaultExercises();
      await setSetting('theme', 'light');
      await setSetting('accent', 'cyan');
      await setSetting('dashboard_widgets', DEFAULT_WIDGETS);
      await setSetting('atlas_clean_start_v3', true);
    } else {
      const currentTypes = await getAll('body_measurement_types');
      if (currentTypes.length === 0) await ensureMeasurementTypes();
      await ensureDefaultExercises();
    }
  }

  window.Atlas.seed = {
    ensureSeeded,
    DEFAULT_MEASUREMENT_TYPES,
    DEFAULT_EXERCISES,
    DEFAULT_WIDGETS
  };
})();
