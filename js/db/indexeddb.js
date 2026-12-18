(function () {
  window.Atlas = window.Atlas || {};

  const DB_NAME = 'AtlasDB';
  const DB_VERSION = 3;
  const KEY_FIELDS = {
    exercises: 'id',
    routines: 'id',
    sessions: 'id',
    settings: 'key',
    meal_plans: 'id',
    meal_logs: 'id',
    hydration_logs: 'id',
    body_weights: 'id',
    body_measurement_types: 'id',
    body_measurements: 'id',
    progress_photos: 'id'
  };

  let dbPromise = null;
  let useFallback = false;
  const memFallback = {
    exercises: {},
    routines: {},
    sessions: {},
    settings: {},
    meal_plans: {},
    meal_logs: {},
    hydration_logs: {},
    body_weights: {},
    body_measurement_types: {},
    body_measurements: {},
    progress_photos: {}
  };

  function getLocalDateKey(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getLocalTimeStr(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function parseLocalDateKey(dateKey) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
  }

  function shiftDateKey(dateKey, deltaDays) {
    const dt = parseLocalDateKey(dateKey);
    dt.setDate(dt.getDate() + deltaDays);
    return getLocalDateKey(dt);
  }

  function formatDateBR(dateKey, withYear) {
    if (!dateKey) return '—';
    const dt = parseLocalDateKey(dateKey);
    return dt.toLocaleDateString('pt-BR', withYear
      ? { day: '2-digit', month: '2-digit', year: 'numeric' }
      : { day: '2-digit', month: '2-digit' });
  }

  function readFallbackStore(storeName) {
    try {
      const raw = localStorage.getItem('atlas_fb_' + storeName);
      return raw ? JSON.parse(raw) : (memFallback[storeName] || {});
    } catch (_) {
      return memFallback[storeName] || {};
    }
  }

  function writeFallbackStore(storeName, mapObj) {
    memFallback[storeName] = mapObj;
    try {
      localStorage.setItem('atlas_fb_' + storeName, JSON.stringify(mapObj));
    } catch (_) {}
  }

  function openDB() {
    if (useFallback) return Promise.resolve(null);
    if (dbPromise) return dbPromise;

    if (typeof indexedDB === 'undefined') {
      useFallback = true;
      return Promise.resolve(null);
    }

    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;

          // Stores da Etapa 1 & 2 (preservados integralmente)
          if (!db.objectStoreNames.contains('exercises')) {
            const exStore = db.createObjectStore('exercises', { keyPath: 'id' });
            exStore.createIndex('muscleGroup', 'muscleGroup', { unique: false });
          }
          if (!db.objectStoreNames.contains('routines')) {
            db.createObjectStore('routines', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('sessions')) {
            const sesStore = db.createObjectStore('sessions', { keyPath: 'id' });
            sesStore.createIndex('date', 'date', { unique: false });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }

          // Migração segura Etapa 3 (Nutrição & Hidratação)
          if (!db.objectStoreNames.contains('meal_plans')) {
            db.createObjectStore('meal_plans', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('meal_logs')) {
            const mLogStore = db.createObjectStore('meal_logs', { keyPath: 'id' });
            mLogStore.createIndex('date', 'date', { unique: false });
          }
          if (!db.objectStoreNames.contains('hydration_logs')) {
            const hLogStore = db.createObjectStore('hydration_logs', { keyPath: 'id' });
            hLogStore.createIndex('date', 'date', { unique: false });
          }

          // Migração segura Etapa 4 (Evolução Física: Peso, Medidas & Fotos)
          if (!db.objectStoreNames.contains('body_weights')) {
            const bwStore = db.createObjectStore('body_weights', { keyPath: 'id' });
            bwStore.createIndex('date', 'date', { unique: false });
          }
          if (!db.objectStoreNames.contains('body_measurement_types')) {
            db.createObjectStore('body_measurement_types', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('body_measurements')) {
            const bmStore = db.createObjectStore('body_measurements', { keyPath: 'id' });
            bmStore.createIndex('date', 'date', { unique: false });
            bmStore.createIndex('typeId', 'typeId', { unique: false });
          }
          if (!db.objectStoreNames.contains('progress_photos')) {
            const ppStore = db.createObjectStore('progress_photos', { keyPath: 'id' });
            ppStore.createIndex('date', 'date', { unique: false });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          useFallback = true;
          resolve(null);
        };
      } catch (_) {
        useFallback = true;
        resolve(null);
      }
    });

    return dbPromise;
  }

  async function getAll(storeName) {
    const db = await openDB();
    if (!db || useFallback) {
      return Object.values(readFallbackStore(storeName));
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve(Object.values(readFallbackStore(storeName)));
      } catch (_) {
        resolve(Object.values(readFallbackStore(storeName)));
      }
    });
  }

  async function getById(storeName, id) {
    const db = await openDB();
    if (!db || useFallback) {
      const mapObj = readFallbackStore(storeName);
      return mapObj[id] || null;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(readFallbackStore(storeName)[id] || null);
      } catch (_) {
        resolve(readFallbackStore(storeName)[id] || null);
      }
    });
  }

  async function putItem(storeName, item) {
    const db = await openDB();
    const keyField = KEY_FIELDS[storeName] || 'id';
    if (!db || useFallback) {
      const mapObj = readFallbackStore(storeName);
      mapObj[item[keyField]] = item;
      writeFallbackStore(storeName, mapObj);
      return item;
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).put(item);
        req.onsuccess = () => resolve(item);
        req.onerror = () => {
          if (storeName === 'progress_photos') {
            reject(new Error('Falha ao gravar fotografia no armazenamento local'));
            return;
          }
          const mapObj = readFallbackStore(storeName);
          mapObj[item[keyField]] = item;
          writeFallbackStore(storeName, mapObj);
          resolve(item);
        };
      } catch (err) {
        if (storeName === 'progress_photos') {
          reject(err);
          return;
        }
        const mapObj = readFallbackStore(storeName);
        mapObj[item[keyField]] = item;
        writeFallbackStore(storeName, mapObj);
        resolve(item);
      }
    });
  }

  async function deleteItem(storeName, id) {
    const db = await openDB();
    if (!db || useFallback) {
      const mapObj = readFallbackStore(storeName);
      delete mapObj[id];
      writeFallbackStore(storeName, mapObj);
      return true;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          const mapObj = readFallbackStore(storeName);
          delete mapObj[id];
          writeFallbackStore(storeName, mapObj);
          resolve(true);
        };
      } catch (_) {
        resolve(true);
      }
    });
  }

  async function replaceAll(data, storeNames) {
    const names = (storeNames || Object.keys(data)).filter((name) => Object.prototype.hasOwnProperty.call(data, name));
    const db = await openDB();
    if (!db || useFallback) {
      const previous = {};
      try {
        for (const name of names) previous[name] = readFallbackStore(name);
        for (const name of names) {
          const mapObj = {};
          const keyField = KEY_FIELDS[name] || 'id';
          for (const item of (data[name] || [])) mapObj[item[keyField]] = item;
          writeFallbackStore(name, mapObj);
        }
      } catch (error) {
        for (const name of names) if (previous[name]) writeFallbackStore(name, previous[name]);
        throw error;
      }
      return true;
    }
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(names, 'readwrite');
        for (const name of names) {
          const store = tx.objectStore(name);
          store.clear();
          for (const item of (data[name] || [])) store.put(item);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('Falha ao restaurar backup'));
        tx.onabort = () => reject(tx.error || new Error('Restauração abortada'));
      } catch (error) {
        if (tx) { try { tx.abort(); } catch (_) {} }
        reject(error);
      }
    });
  }

  async function getSetting(key, fallback) {
    const row = await getById('settings', key);
    return row ? row.value : (fallback === undefined ? null : fallback);
  }

  async function setSetting(key, value) {
    return putItem('settings', { key, value });
  }

  window.Atlas.db = {
    openDB,
    getAll,
    getById,
    putItem,
    deleteItem,
    replaceAll,
    getSetting,
    setSetting,
    getLocalDateKey,
    getLocalTimeStr,
    parseLocalDateKey,
    shiftDateKey,
    formatDateBR
  };
})();
