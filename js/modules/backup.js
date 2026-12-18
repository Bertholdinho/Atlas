(function () {
  window.Atlas = window.Atlas || {};

  const STORE_NAMES = [
    'exercises', 'routines', 'sessions', 'settings', 'meal_plans', 'meal_logs',
    'hydration_logs', 'body_weights', 'body_measurement_types', 'body_measurements', 'progress_photos'
  ];

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function blobToMarker(value) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return {
      __atlasBinary: true,
      type: value.type || 'application/octet-stream',
      name: value.name || null,
      lastModified: value.lastModified || null,
      data: bytesToBase64(bytes)
    };
  }

  async function encode(value) {
    if (typeof Blob !== 'undefined' && value instanceof Blob) return blobToMarker(value);
    if (Array.isArray(value)) return Promise.all(value.map(encode));
    if (value && typeof value === 'object') {
      const output = {};
      for (const [key, child] of Object.entries(value)) output[key] = await encode(child);
      return output;
    }
    return value;
  }

  function decode(value) {
    if (Array.isArray(value)) return value.map(decode);
    if (value && typeof value === 'object') {
      if (value.__atlasBinary === true && typeof value.data === 'string') {
        const blob = new Blob([base64ToBytes(value.data)], { type: value.type || 'application/octet-stream' });
        if (value.name && typeof File !== 'undefined') {
          try { return new File([blob], value.name, { type: blob.type, lastModified: value.lastModified || Date.now() }); } catch (_) {}
        }
        return blob;
      }
      const output = {};
      for (const [key, child] of Object.entries(value)) output[key] = decode(child);
      return output;
    }
    return value;
  }

  async function sha256(text) {
    if (!window.crypto || !window.crypto.subtle) throw new Error('SHA-256 indisponível neste navegador');
    const bytes = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  const SENSITIVE_SETTINGS = new Set(['auth_session']);
  async function collectData() {
    const data = {};
    for (const storeName of STORE_NAMES) {
      data[storeName] = await window.Atlas.db.getAll(storeName).then(encode);
    }
    // Nunca exportar credencial/sessão: checksum não é criptografia.
    data.settings = (data.settings || []).filter((row) => row && !SENSITIVE_SETTINGS.has(row.key))
      .map((row) => row.key === 'user_profile' && row.value
        ? { ...row, value: { ...row.value, passwordHash: undefined } } : row);
    return data;
  }

  function download(content, filename) {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function exportBackup() {
    const data = await collectData();
    const payload = {
      app: 'Atlas',
      version: 1,
      exportedAt: new Date().toISOString(),
      checksum: await sha256(JSON.stringify(data)),
      data
    };
    const filename = `atlas-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const text = JSON.stringify(payload, null, 2);
    try { await window.Atlas.db.setSetting('last_backup_at', payload.exportedAt); } catch (_) {}
    // Share sheet (Drive/WhatsApp/arquivos) quando disponível; senão download.
    try {
      const file = new File([text], filename, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Backup Atlas' });
        return payload;
      }
    } catch (e) { if (e && e.name === 'AbortError') return payload; }
    download(text, filename);
    return payload;
  }

  async function importBackup(file) {
    if (!file) throw new Error('Nenhum arquivo selecionado');
    let payload;
    try { payload = JSON.parse(await file.text()); } catch (_) { throw new Error('Arquivo JSON inválido'); }
    if (!payload || payload.app !== 'Atlas' || !payload.data || !payload.checksum) {
      throw new Error('Formato de backup inválido');
    }
    const actualChecksum = await sha256(JSON.stringify(payload.data));
    if (actualChecksum !== payload.checksum) throw new Error('Arquivo corrompido ou adulterado');

    const cleanData = {};
    for (const storeName of STORE_NAMES) {
      cleanData[storeName] = Array.isArray(payload.data[storeName])
        ? payload.data[storeName].map(decode)
        : [];
    }
    // Preserva o login atual do aparelho (backup não carrega credencial).
    try {
      const currentProfile = await window.Atlas.db.getSetting('user_profile', null);
      const currentSession = await window.Atlas.db.getSetting('auth_session', null);
      cleanData.settings = (cleanData.settings || []).filter((r) => r && r.key !== 'user_profile' && r.key !== 'auth_session');
      if (currentProfile) cleanData.settings.push({ key: 'user_profile', value: currentProfile });
      if (currentSession !== null) cleanData.settings.push({ key: 'auth_session', value: currentSession });
    } catch (_) {}
    await window.Atlas.db.replaceAll(cleanData, STORE_NAMES);
    return payload;
  }

  window.Atlas.backup = { exportBackup, importBackup, STORE_NAMES };
})();
