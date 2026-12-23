// Offline IndexedDB persistence for question banks, user progress, and ZIP image blobs
window.QuizStorage = (() => {
  const DB_NAME = 'quizspark_web_db';
  const DB_VERSION = 1;
  const STORE_KV = 'kv';
  const STORE_IMAGES = 'images';

  const BANKS_KEY = 'quiz_banks_v1';
  const PROGRESS_KEY = 'user_progress_v1';
  const BUILTIN_VERSION_KEY = 'builtin_banks_version';
  const TARGET_BUILTIN_VERSION = '2026-12-23-v3';

  let dbPromise = null;
  const objectUrlCache = new Map();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_IMAGES)) {
          db.createObjectStore(STORE_IMAGES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function kvGet(key) {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_KV, 'readonly');
        const req = tx.objectStore(STORE_KV).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    }
  }

  async function kvSet(key, value) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_KV, 'readwrite');
        const req = tx.objectStore(STORE_KV).put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    }
  }

  async function saveImageBlob(id, blob) {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const req = tx.objectStore(STORE_IMAGES).put(blob, id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function saveImageBatch(entries) {
    if (!entries || !entries.length) return;
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const store = tx.objectStore(STORE_IMAGES);
      for (const [id, blob] of entries) {
        store.put(blob, id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getImageUrl(ref) {
    if (!ref) return '';
    if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:') || ref.startsWith('blob:')) {
      return ref;
    }
    if (ref.startsWith('idb://')) {
      const id = ref.slice(6);
      if (objectUrlCache.has(id)) return objectUrlCache.get(id);
      try {
        const db = await openDB();
        const blob = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_IMAGES, 'readonly');
          const req = tx.objectStore(STORE_IMAGES).get(id);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        if (!blob) return '';
        const url = URL.createObjectURL(blob);
        objectUrlCache.set(id, url);
        return url;
      } catch (_) {
        return '';
      }
    }
    return ref;
  }

  async function deleteBankImages(bankId) {
    try {
      const prefix = `${bankId}/`;
      for (const [k, url] of objectUrlCache.entries()) {
        if (k.startsWith(prefix)) {
          URL.revokeObjectURL(url);
          objectUrlCache.delete(k);
        }
      }
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_IMAGES, 'readwrite');
        const store = tx.objectStore(STORE_IMAGES);
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
              cursor.delete();
            }
            cursor.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {}
  }

  function defaultProgress() {
    return {
      masteredIds: [],
      wrongIds: [],
      wrongCounts: {},
      easySkippedIds: [],
      favoriteIds: [],
      lastQuestionIdByScope: {},
      lastIndexByScope: {},
      savedAttempts: {},
      aiConfig: {
        baseUrl: 'https://api.deepseek.com',
        apiKey: '',
        model: 'deepseek-chat',
        autoGenerateWhenEmpty: false
      },
      soundEnabled: true,
      autoNextOnCorrect: false,
      totalAnswered: 0,
      bestStreak: 0
    };
  }

  async function fetchBuiltinBanks() {
    const res = await fetch('./banks/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('无法读取内置题库清单');
    const manifest = await res.json();
    const banks = [];
    for (const item of manifest.banks || []) {
      const bRes = await fetch(item.path, { cache: 'no-cache' });
      if (!bRes.ok) throw new Error(`无法加载题库：${item.name}`);
      banks.push(await bRes.json());
    }
    return { version: manifest.version || TARGET_BUILTIN_VERSION, banks };
  }

  async function loadBanks() {
    const savedVersion = await kvGet(BUILTIN_VERSION_KEY);
    if (savedVersion !== TARGET_BUILTIN_VERSION) {
      try {
        const { version, banks } = await fetchBuiltinBanks();
        const existing = await kvGet(BANKS_KEY);
        // First time upgrading from the old starter template: wipe old banks & progress.
        // Subsequent built-in bank additions (v1 -> v2+): preserve existing banks & progress and add new built-in banks.
        if (!savedVersion || !Array.isArray(existing) || existing.length === 0) {
          await saveBanks(banks);
          await saveProgress(defaultProgress());
          await kvSet(BUILTIN_VERSION_KEY, version);
          return banks;
        }
        const existingIds = new Set(existing.map(b => b.id));
        const newBuiltins = banks.filter(b => !existingIds.has(b.id));
        const merged = [...newBuiltins, ...existing];
        await saveBanks(merged);
        await kvSet(BUILTIN_VERSION_KEY, version);
        return merged;
      } catch (_) {
        const fallback = await kvGet(BANKS_KEY);
        if (Array.isArray(fallback) && fallback.length > 0) return fallback;
        return [];
      }
    }
    const saved = await kvGet(BANKS_KEY);
    if (!Array.isArray(saved)) {
      return [];
    }
    return saved;
  }

  async function saveBanks(banks) {
    await kvSet(BANKS_KEY, banks);
  }

  async function loadProgress() {
    const saved = await kvGet(PROGRESS_KEY);
    if (!saved || typeof saved !== 'object') return defaultProgress();
    const def = defaultProgress();
    return {
      masteredIds: Array.isArray(saved.masteredIds) ? saved.masteredIds : [],
      wrongIds: Array.isArray(saved.wrongIds) ? saved.wrongIds : [],
      wrongCounts: saved.wrongCounts && typeof saved.wrongCounts === 'object' ? saved.wrongCounts : {},
      easySkippedIds: Array.isArray(saved.easySkippedIds) ? saved.easySkippedIds : [],
      favoriteIds: Array.isArray(saved.favoriteIds) ? saved.favoriteIds : [],
      lastQuestionIdByScope: saved.lastQuestionIdByScope && typeof saved.lastQuestionIdByScope === 'object' ? saved.lastQuestionIdByScope : {},
      lastIndexByScope: saved.lastIndexByScope && typeof saved.lastIndexByScope === 'object' ? saved.lastIndexByScope : {},
      savedAttempts: saved.savedAttempts && typeof saved.savedAttempts === 'object' ? saved.savedAttempts : {},
      aiConfig: {
        ...def.aiConfig,
        ...(saved.aiConfig && typeof saved.aiConfig === 'object' ? saved.aiConfig : {})
      },
      soundEnabled: typeof saved.soundEnabled === 'boolean' ? saved.soundEnabled : true,
      autoNextOnCorrect: typeof saved.autoNextOnCorrect === 'boolean' ? saved.autoNextOnCorrect : false,
      totalAnswered: Number.isFinite(saved.totalAnswered) ? saved.totalAnswered : 0,
      bestStreak: Number.isFinite(saved.bestStreak) ? saved.bestStreak : 0
    };
  }

  async function saveProgress(progress) {
    await kvSet(PROGRESS_KEY, progress);
  }

  return {
    loadBanks,
    saveBanks,
    loadProgress,
    saveProgress,
    saveImageBlob,
    saveImageBatch,
    getImageUrl,
    deleteBankImages,
    defaultProgress
  };
})();
