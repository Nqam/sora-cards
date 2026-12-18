import {
  AppSettings,
  Card,
  DailyDeckCounts,
  Deck,
  DEFAULT_SETTINGS,
  Note,
  NoteType,
  ReviewLog,
} from '../types';

const DB_NAME = 'sora_cards_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('decks')) {
        db.createObjectStore('decks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('noteTypes')) {
        db.createObjectStore('noteTypes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('cards')) {
        const cards = db.createObjectStore('cards', { keyPath: 'id' });
        cards.createIndex('by_deck', 'deckId', { unique: false });
        cards.createIndex('by_note', 'noteId', { unique: false });
      }
      if (!db.objectStoreNames.contains('media')) {
        db.createObjectStore('media', { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains('revlog')) {
        const revlog = db.createObjectStore('revlog', { keyPath: 'id' });
        revlog.createIndex('by_day', 'dayNum', { unique: false });
        revlog.createIndex('by_card', 'cardId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqPromise(tx.objectStore(storeName).getAll());
}

async function putOne<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  await txDone(tx);
}

export async function putMany<T>(
  storeName: string,
  items: T[],
  chunkSize = 400,
  onChunk?: (done: number, total: number) => void
): Promise<void> {
  if (items.length === 0) return;
  const db = await openDB();
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of chunk) {
      store.put(item);
    }
    await txDone(tx);
    onChunk?.(Math.min(i + chunk.length, items.length), items.length);
  }
}

export const storage = {
  // Decks
  getDecks: () => getAll<Deck>('decks'),
  putDeck: (deck: Deck) => putOne('decks', deck),
  putDecks: (decks: Deck[]) => putMany('decks', decks),

  // NoteTypes
  getNoteTypes: () => getAll<NoteType>('noteTypes'),
  putNoteTypes: (nts: NoteType[]) => putMany('noteTypes', nts),

  // Notes
  getNotes: () => getAll<Note>('notes'),
  putNote: (note: Note) => putOne('notes', note),
  putNotes: (notes: Note[], onChunk?: (d: number, t: number) => void) =>
    putMany('notes', notes, 400, onChunk),

  // Cards
  getCards: () => getAll<Card>('cards'),
  putCard: (card: Card) => putOne('cards', card),
  putCards: (cards: Card[], onChunk?: (d: number, t: number) => void) =>
    putMany('cards', cards, 400, onChunk),

  // Media
  async getMediaBlob(name: string): Promise<Blob | null> {
    const db = await openDB();
    const tx = db.transaction('media', 'readonly');
    const row = await reqPromise<{ name: string; blob: Blob } | undefined>(
      tx.objectStore('media').get(name)
    );
    return row ? row.blob : null;
  },
  putMediaBatch: (
    entries: { name: string; blob: Blob }[],
    onChunk?: (d: number, t: number) => void
  ) => putMany('media', entries, 50, onChunk),
  getMediaAll: () => getAll<{ name: string; blob: Blob }>('media'),

  async getLocalSummary(): Promise<{
    decksCount: number;
    cardsCount: number;
    revlogsCount: number;
  }> {
    const [decks, cards, revlogs] = await Promise.all([
      getAll<Deck>('decks'),
      getAll<Card>('cards'),
      getAll<ReviewLog>('revlog'),
    ]);
    return {
      decksCount: decks.length,
      cardsCount: cards.length,
      revlogsCount: revlogs.length,
    };
  },

  async getSavedFileHandle(): Promise<any | null> {
    try {
      const db = await openDB();
      const tx = db.transaction('meta', 'readonly');
      const row = await reqPromise<{ key: string; value: any } | undefined>(
        tx.objectStore('meta').get('backupFileHandle')
      );
      return row ? row.value : null;
    } catch {
      return null;
    }
  },
  async saveFileHandle(handle: any): Promise<void> {
    await putOne('meta', { key: 'backupFileHandle', value: handle });
  },
  async clearFileHandle(): Promise<void> {
    const db = await openDB();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete('backupFileHandle');
    await txDone(tx);
  },

  // Review logs
  getRevlogs: () => getAll<ReviewLog>('revlog'),
  putRevlog: (log: ReviewLog) => putOne('revlog', log),
  async deleteRevlog(id: number): Promise<void> {
    const db = await openDB();
    const tx = db.transaction('revlog', 'readwrite');
    tx.objectStore('revlog').delete(id);
    await txDone(tx);
  },

  // Meta (settings & daily counts)
  async getSettings(): Promise<AppSettings> {
    const db = await openDB();
    const tx = db.transaction('meta', 'readonly');
    const row = await reqPromise<{ key: string; value: AppSettings } | undefined>(
      tx.objectStore('meta').get('settings')
    );
    return row ? { ...DEFAULT_SETTINGS, ...row.value } : { ...DEFAULT_SETTINGS };
  },
  async saveSettings(settings: AppSettings): Promise<void> {
    await putOne('meta', { key: 'settings', value: settings });
  },
  async getDailyCounts(): Promise<Record<number, DailyDeckCounts>> {
    const db = await openDB();
    const tx = db.transaction('meta', 'readonly');
    const row = await reqPromise<
      { key: string; value: Record<number, DailyDeckCounts> } | undefined
    >(tx.objectStore('meta').get('dailyCounts'));
    return row ? row.value : {};
  },
  async saveDailyCounts(counts: Record<number, DailyDeckCounts>): Promise<void> {
    await putOne('meta', { key: 'dailyCounts', value: counts });
  },

  // Cascade delete deck + subdecks
  async deleteDeckCascade(deckId: number): Promise<void> {
    const [decks, cards] = await Promise.all([getAll<Deck>('decks'), getAll<Card>('cards')]);
    const target = decks.find((d) => d.id === deckId);
    if (!target) return;
    const prefix = target.name + '::';
    const deckIdsToDelete = new Set(
      decks.filter((d) => d.id === deckId || d.name.startsWith(prefix)).map((d) => d.id)
    );
    const cardsToDelete = cards.filter((c) => deckIdsToDelete.has(c.deckId));
    const remainingCards = cards.filter((c) => !deckIdsToDelete.has(c.deckId));
    const remainingNoteIds = new Set(remainingCards.map((c) => c.noteId));
    const noteIdsToDelete = new Set(
      cardsToDelete.map((c) => c.noteId).filter((nid) => !remainingNoteIds.has(nid))
    );

    const db = await openDB();
    const tx = db.transaction(['decks', 'cards', 'notes'], 'readwrite');
    for (const id of deckIdsToDelete) tx.objectStore('decks').delete(id);
    for (const c of cardsToDelete) tx.objectStore('cards').delete(c.id);
    for (const nid of noteIdsToDelete) tx.objectStore('notes').delete(nid);
    await txDone(tx);
  },

  // Reset deck progress (including FSRS state & today's dailyCounts)
  async resetDeckProgress(deckId: number): Promise<void> {
    const [decks, cards, dailyCounts] = await Promise.all([
      getAll<Deck>('decks'),
      getAll<Card>('cards'),
      storage.getDailyCounts(),
    ]);
    const target = decks.find((d) => d.id === deckId);
    if (!target) return;
    const prefix = target.name + '::';
    const deckIds = new Set(
      decks.filter((d) => d.id === deckId || d.name.startsWith(prefix)).map((d) => d.id)
    );
    const updated: Card[] = cards
      .filter((c) => deckIds.has(c.deckId))
      .map((c, idx) => ({
        ...c,
        state: 0,
        queue: 0,
        due: idx + 1,
        ivl: 0,
        factor: 2500,
        reps: 0,
        lapses: 0,
        stepIndex: 0,
        buriedUntilDay: undefined,
        fsrs: undefined,
      }));
    await putMany('cards', updated);

    const nextDaily = { ...dailyCounts };
    for (const did of deckIds) {
      delete nextDaily[did];
    }
    await storage.saveDailyCounts(nextDaily);
  },

  // Export & Import JSON backup (decks, noteTypes, notes, cards, revlog, settings)
  async exportBackupJson(): Promise<string> {
    const [decks, noteTypes, notes, cards, revlog, settings, dailyCounts] = await Promise.all([
      getAll<Deck>('decks'),
      getAll<NoteType>('noteTypes'),
      getAll<Note>('notes'),
      getAll<Card>('cards'),
      getAll<ReviewLog>('revlog'),
      storage.getSettings(),
      storage.getDailyCounts(),
    ]);
    return JSON.stringify({
      version: 1,
      exportedAt: Date.now(),
      decks,
      noteTypes,
      notes,
      cards,
      revlog,
      settings,
      dailyCounts,
    });
  },

  async importBackupJson(
    jsonStr: string,
    replaceExisting = true
  ): Promise<{ decksCount: number; cardsCount: number }> {
    const data = JSON.parse(jsonStr);
    if (!data || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
      throw new Error('Invalid backup file format');
    }
    if (replaceExisting) {
      const db = await openDB();
      const tx = db.transaction(
        ['decks', 'noteTypes', 'notes', 'cards', 'revlog'],
        'readwrite'
      );
      for (const s of ['decks', 'noteTypes', 'notes', 'cards', 'revlog']) {
        tx.objectStore(s).clear();
      }
      await txDone(tx);
    }
    await putMany('decks', data.decks);
    if (Array.isArray(data.noteTypes)) await putMany('noteTypes', data.noteTypes);
    if (Array.isArray(data.notes)) await putMany('notes', data.notes);
    await putMany('cards', data.cards);
    if (Array.isArray(data.revlog)) await putMany('revlog', data.revlog);
    if (data.settings) {
      await storage.saveSettings({ ...DEFAULT_SETTINGS, ...data.settings });
    }
    if (data.dailyCounts) await storage.saveDailyCounts(data.dailyCounts);
    return { decksCount: data.decks.length, cardsCount: data.cards.length };
  },

  async exportBackupZipBlob(): Promise<Blob> {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const json = await storage.exportBackupJson();
    zip.file('data.json', json);
    const mediaList = await storage.getMediaAll();
    const mediaFolder = zip.folder('media');
    if (mediaFolder) {
      for (const m of mediaList) {
        mediaFolder.file(m.name, m.blob);
      }
    }
    return zip.generateAsync({
      type: 'blob',
      compression: 'STORE',
    });
  },

  async importBackupFile(
    file: File | Blob
  ): Promise<{ decksCount: number; cardsCount: number; mediaCount: number }> {
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const isZip = header.length >= 2 && header[0] === 0x50 && header[1] === 0x4b;

    if (!isZip) {
      const text = await file.text();
      const res = await storage.importBackupJson(text, true);
      return { ...res, mediaCount: 0 };
    }

    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const dataEntry = zip.file('data.json');
    if (!dataEntry) {
      throw new Error('Invalid .soracards archive: data.json not found');
    }
    const jsonText = await dataEntry.async('string');
    const res = await storage.importBackupJson(jsonText, true);

    const mediaFiles = Object.values(zip.files).filter(
      (f) => !f.dir && f.name.startsWith('media/')
    );
    let mediaCount = 0;
    const batch: { name: string; blob: Blob }[] = [];
    for (let i = 0; i < mediaFiles.length; i++) {
      const entry = mediaFiles[i];
      const name = entry.name.slice('media/'.length);
      if (!name) continue;
      const blob = await entry.async('blob');
      batch.push({ name, blob });
      mediaCount++;
      if (batch.length >= 50 || i === mediaFiles.length - 1) {
        await storage.putMediaBatch(batch.splice(0, batch.length));
      }
    }
    return { ...res, mediaCount };
  },

  async clearAllData(): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(
      ['decks', 'noteTypes', 'notes', 'cards', 'media', 'revlog', 'meta'],
      'readwrite'
    );
    for (const s of ['decks', 'noteTypes', 'notes', 'cards', 'media', 'revlog', 'meta']) {
      tx.objectStore(s).clear();
    }
    await txDone(tx);
  },
};
