(function () {
  window.Atlas = window.Atlas || {};

  const DEFAULTS = {
    workout: { enabled: false, days: [2, 4, 6], time: '18:00' },
    meals: { enabled: false, times: { breakfast: '08:00', lunch: '12:30', snack: '16:00', dinner: '20:00' } },
    hydration: { enabled: false, interval: 2, start: '08:00', end: '22:00' }
  };

  function nativePlugin() {
    return window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.LocalNotifications
      ? window.Capacitor.Plugins.LocalNotifications : null;
  }

  function mergePrefs(prefs) {
    const source = prefs || {};
    return {
      workout: { ...DEFAULTS.workout, ...(source.workout || {}), days: Array.isArray(source.workout?.days) ? source.workout.days : DEFAULTS.workout.days.slice() },
      meals: { ...DEFAULTS.meals, ...(source.meals || {}), times: { ...DEFAULTS.meals.times, ...(source.meals?.times || {}) } },
      hydration: { ...DEFAULTS.hydration, ...(source.hydration || {}) }
    };
  }

  function minutesOf(time) {
    const [hour, minute] = String(time || '00:00').split(':').map(Number);
    return (hour || 0) * 60 + (minute || 0);
  }

  function addTime(start, offset) {
    const total = minutesOf(start) + offset;
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  async function cancelPending(plugin) {
    const pending = await plugin.getPending();
    if (pending?.notifications?.length) await plugin.cancel({ notifications: pending.notifications.map((item) => ({ id: item.id })) });
  }

  async function syncNotifications(prefs, showToast) {
    const normalized = mergePrefs(prefs);
    const plugin = nativePlugin();
    if (!plugin) {
      console.info('[Atlas] Notificações simuladas no navegador:', normalized);
      if (showToast) showToast('Notificações reais ativas apenas no app Android');
      return { native: false, scheduled: 0 };
    }

    const permission = await plugin.requestPermissions();
    if (permission.display !== 'granted') throw new Error('Permissão de notificações não concedida');
    await plugin.createChannel({ id: 'atlas-reminders', name: 'Lembretes Atlas', description: 'Lembretes de treino, refeições e hidratação', importance: 4, visibility: 1 });
    await cancelPending(plugin);

    const notifications = [];
    let id = 1000;
    if (normalized.workout.enabled) {
      for (const weekday of normalized.workout.days) {
        const [hour, minute] = normalized.workout.time.split(':').map(Number);
        notifications.push({ id: id++, title: 'Treino Atlas', body: 'Está na hora do seu treino planejado.', channelId: 'atlas-reminders', schedule: { on: { weekday: Number(weekday), hour, minute }, allowWhileIdle: true } });
      }
    }
    if (normalized.meals.enabled) {
      const labels = { breakfast: 'café da manhã', lunch: 'almoço', snack: 'lanche', dinner: 'jantar' };
      for (const [key, time] of Object.entries(normalized.meals.times)) {
        const [hour, minute] = time.split(':').map(Number);
        notifications.push({ id: id++, title: 'Refeição Atlas', body: `Lembrete do seu ${labels[key] || 'refeição'}.`, channelId: 'atlas-reminders', schedule: { on: { hour, minute }, allowWhileIdle: true } });
      }
    }
    if (normalized.hydration.enabled) {
      const start = minutesOf(normalized.hydration.start);
      const end = minutesOf(normalized.hydration.end);
      for (let minute = start; minute <= end; minute += Number(normalized.hydration.interval || 2) * 60) {
        const time = addTime(normalized.hydration.start, minute - start);
        const [hour, min] = time.split(':').map(Number);
        notifications.push({ id: id++, title: 'Hidratação Atlas', body: 'Beba água para manter sua meta em dia.', channelId: 'atlas-reminders', schedule: { on: { hour, minute: min }, allowWhileIdle: true } });
      }
    }
    if (notifications.length) await plugin.schedule({ notifications });
    return { native: true, scheduled: notifications.length };
  }

  async function scheduleTestNotification() {
    const plugin = nativePlugin();
    if (!plugin) {
      console.info('[Atlas] Teste de notificação agendado para daqui a 10 segundos (simulação web).');
      return { native: false };
    }
    const permission = await plugin.requestPermissions();
    if (permission.display !== 'granted') throw new Error('Permissão de notificações não concedida');
    await plugin.createChannel({ id: 'atlas-reminders', name: 'Lembretes Atlas', importance: 4 });
    await plugin.schedule({ notifications: [{ id: 9999, title: 'Teste Atlas', body: 'As notificações do Atlas estão funcionando.', channelId: 'atlas-reminders', schedule: { at: new Date(Date.now() + 10000), allowWhileIdle: true } }] });
    return { native: true };
  }

  window.Atlas.notifications = { DEFAULTS, mergePrefs, syncNotifications, scheduleTestNotification, nativePlugin };
})();
