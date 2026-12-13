import JSZip from 'jszip';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { decompress as zstdDecompress } from 'fzstd';
import {
  Card,
  CardTemplate,
  Deck,
  DEFAULT_DECK_OPTIONS,
  ImportSummary,
  Note,
  NoteType,
} from '../types';
import {
  decodeMediaEntriesProtobuf,
  decodeNotetypeConfigProtobuf,
  decodeTemplateConfigProtobuf,
} from './protobuf';
import { storage } from '../db/storage';

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function loadWasmBinary(): Promise<Uint8Array> {
  const baseHref =
    typeof document !== 'undefined'
      ? document.baseURI.endsWith('/')
        ? document.baseURI
        : document.baseURI + '/'
      : '';
  const candidates = Array.from(
    new Set(
      [
        sqlWasmUrl,
        baseHref ? new URL('./sql-wasm.wasm', baseHref).href : '',
        './sql-wasm.wasm',
      ].filter(Boolean)
    )
  );

  let lastErr: unknown = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      // Verify WASM magic header: \0asm
      if (
        bytes.length >= 4 &&
        bytes[0] === 0x00 &&
        bytes[1] === 0x61 &&
        bytes[2] === 0x73 &&
        bytes[3] === 0x6d
      ) {
        return bytes;
      }
      lastErr = new Error(`Invalid WASM header from ${url}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Failed to load SQLite WASM: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
  );
}

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      const wasmBinary = await loadWasmBinary();
      return initSqlJs({ wasmBinary });
    })().catch((err) => {
      sqlJsPromise = null;
      throw err;
    });
  }
  return sqlJsPromise;
}

function isZstd(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x28 &&
    bytes[1] === 0xb5 &&
    bytes[2] === 0x2f &&
    bytes[3] === 0xfd
  );
}

function maybeDecompressZstd(bytes: Uint8Array): Uint8Array {
  return isZstd(bytes) ? zstdDecompress(bytes) : bytes;
}

function guessMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
    case 'oga':
      return 'audio/ogg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'application/octet-stream';
  }
}

export interface ParsedApkgData {
  decks: Deck[];
  noteTypes: NoteType[];
  notes: Note[];
  cards: Card[];
  mediaMap: Record<string, string>;
  zip: JSZip;
}

function ensureAncestorDecks(deckList: Deck[]): Deck[] {
  const byName = new Map<string, Deck>();
  for (const d of deckList) {
    byName.set(d.name, d);
  }
  let nextId = Date.now();
  for (const d of [...deckList]) {
    const parts = d.name.split('::');
    for (let i = 1; i < parts.length; i++) {
      const ancestorName = parts.slice(0, i).join('::');
      if (!byName.has(ancestorName)) {
        const ancestor: Deck = {
          id: nextId++,
          name: ancestorName,
          options: { ...DEFAULT_DECK_OPTIONS },
          createdAt: Date.now(),
        };
        byName.set(ancestorName, ancestor);
      }
    }
  }
  return Array.from(byName.values());
}

export function parseSqliteCollection(db: Database): {
  decks: Deck[];
  noteTypes: NoteType[];
  notes: Note[];
  cards: Card[];
} {
  const tablesRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table'"
  );
  const tableNames = new Set(
    (tablesRes[0]?.values ?? []).map((r) => String(r[0]))
  );

  const decks: Deck[] = [];
  const noteTypes: NoteType[] = [];

  if (tableNames.has('notetypes') && tableNames.has('templates') && tableNames.has('decks')) {
    // Schema 18 (Anki 2.1.50+ / anki21b)
    const deckRows = db.exec('SELECT id, name FROM decks')[0]?.values ?? [];
    for (const [idRaw, nameRaw] of deckRows) {
      const name = String(nameRaw).replace(/\x1f/g, '::');
      if (name === 'Default' && deckRows.length > 1) {
        // Keep Default only if cards reference it later
      }
      decks.push({
        id: Number(idRaw),
        name,
        options: { ...DEFAULT_DECK_OPTIONS },
        createdAt: Date.now(),
      });
    }

    const fieldsByNt = new Map<number, string[]>();
    if (tableNames.has('fields')) {
      const fieldRows =
        db.exec('SELECT ntid, ord, name FROM fields ORDER BY ntid, ord')[0]?.values ?? [];
      for (const [ntidRaw, , nameRaw] of fieldRows) {
        const ntid = Number(ntidRaw);
        if (!fieldsByNt.has(ntid)) fieldsByNt.set(ntid, []);
        fieldsByNt.get(ntid)!.push(String(nameRaw));
      }
    }

    const tmplByNt = new Map<number, CardTemplate[]>();
    const tmplRows =
      db.exec('SELECT ntid, ord, name, config FROM templates ORDER BY ntid, ord')[0]
        ?.values ?? [];
    for (const [ntidRaw, ordRaw, nameRaw, configRaw] of tmplRows) {
      const ntid = Number(ntidRaw);
      const ord = Number(ordRaw);
      const name = String(nameRaw);
      let qfmt = '';
      let afmt = '';
      if (configRaw instanceof Uint8Array) {
        const decoded = decodeTemplateConfigProtobuf(configRaw);
        qfmt = decoded.qfmt;
        afmt = decoded.afmt;
      }
      if (!tmplByNt.has(ntid)) tmplByNt.set(ntid, []);
      tmplByNt.get(ntid)!.push({ name, ord, qfmt, afmt });
    }

    const ntRows =
      db.exec('SELECT id, name, config FROM notetypes')[0]?.values ?? [];
    for (const [idRaw, nameRaw, configRaw] of ntRows) {
      const id = Number(idRaw);
      let isCloze = false;
      let css = '';
      if (configRaw instanceof Uint8Array) {
        const decoded = decodeNotetypeConfigProtobuf(configRaw);
        isCloze = decoded.isCloze;
        css = decoded.css;
      }
      noteTypes.push({
        id,
        name: String(nameRaw),
        isCloze,
        css,
        fields: fieldsByNt.get(id) ?? [],
        templates: tmplByNt.get(id) ?? [],
      });
    }
  } else {
    // Legacy Schema 11 (collection.anki2 / collection.anki21)
    const colRows = db.exec('SELECT models, decks FROM col')[0]?.values ?? [];
    if (colRows.length > 0) {
      const modelsJson = JSON.parse(String(colRows[0][0] || '{}'));
      const decksJson = JSON.parse(String(colRows[0][1] || '{}'));

      for (const [idStr, d] of Object.entries<any>(decksJson)) {
        decks.push({
          id: Number(idStr),
          name: String(d.name || 'Default'),
          options: { ...DEFAULT_DECK_OPTIONS },
          createdAt: Date.now(),
        });
      }

      for (const [idStr, m] of Object.entries<any>(modelsJson)) {
        const fields = Array.isArray(m.flds)
          ? [...m.flds]
              .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0))
              .map((f) => String(f.name))
          : [];
        const templates: CardTemplate[] = Array.isArray(m.tmpls)
          ? [...m.tmpls]
              .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0))
              .map((t, idx) => ({
                name: String(t.name || `Card ${idx + 1}`),
                ord: Number(t.ord ?? idx),
                qfmt: String(t.qfmt || ''),
                afmt: String(t.afmt || ''),
              }))
          : [];
        noteTypes.push({
          id: Number(idStr),
          name: String(m.name || 'Basic'),
          isCloze: Number(m.type) === 1,
          css: String(m.css || ''),
          fields,
          templates,
        });
      }
    }
  }

  // Notes
  const notes: Note[] = [];
  const noteRows = db.exec('SELECT id, mid, tags, flds FROM notes')[0]?.values ?? [];
  for (const [idRaw, midRaw, tagsRaw, fldsRaw] of noteRows) {
    notes.push({
      id: Number(idRaw),
      modelId: Number(midRaw),
      tags: String(tagsRaw || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean),
      fields: String(fldsRaw || '').split('\x1f'),
    });
  }

  // Cards (reset scheduling to New so user starts fresh, or preserve if desired — we start fresh for imported decks)
  const cards: Card[] = [];
  const cardRows = db.exec('SELECT id, nid, did, ord FROM cards')[0]?.values ?? [];
  const referencedDeckIds = new Set<number>();
  cardRows.forEach(([idRaw, nidRaw, didRaw, ordRaw], idx) => {
    const deckId = Number(didRaw);
    referencedDeckIds.add(deckId);
    cards.push({
      id: Number(idRaw),
      noteId: Number(nidRaw),
      deckId,
      ord: Number(ordRaw),
      state: 0,
      queue: 0,
      due: idx + 1,
      ivl: 0,
      factor: 2500,
      reps: 0,
      lapses: 0,
      stepIndex: 0,
    });
  });

  // Filter out empty "Default" deck if it has no cards and other decks exist
  const filteredDecks = decks.filter(
    (d) =>
      !(
        d.name === 'Default' &&
        !referencedDeckIds.has(d.id) &&
        decks.length > 1
      )
  );

  return {
    decks: ensureAncestorDecks(filteredDecks),
    noteTypes,
    notes,
    cards,
  };
}

export async function parseApkgBuffer(
  buffer: ArrayBuffer | Uint8Array,
  sqlJsOverride?: SqlJsStatic
): Promise<ParsedApkgData> {
  const zip = await JSZip.loadAsync(buffer);
  const dbEntry =
    zip.file('collection.anki21b') ??
    zip.file('collection.anki21') ??
    zip.file('collection.anki2');

  if (!dbEntry) {
    throw new Error('Invalid .apkg: collection database not found');
  }

  const rawDbBytes = await dbEntry.async('uint8array');
  const dbBytes = maybeDecompressZstd(rawDbBytes);

  const SQL = sqlJsOverride ?? (await getSqlJs());
  const db = new SQL.Database(dbBytes);
  let parsed;
  try {
    parsed = parseSqliteCollection(db);
  } finally {
    db.close();
  }

  // Media mapping
  let mediaMap: Record<string, string> = {};
  const mediaEntry = zip.file('media');
  if (mediaEntry) {
    const rawMedia = await mediaEntry.async('uint8array');
    const decompressedMedia = maybeDecompressZstd(rawMedia);
    const trimmedStart = decompressedMedia.find((b) => b > 32);
    if (trimmedStart === 0x7b /* '{' */) {
      try {
        mediaMap = JSON.parse(new TextDecoder('utf-8').decode(decompressedMedia));
      } catch {
        mediaMap = decodeMediaEntriesProtobuf(decompressedMedia);
      }
    } else {
      mediaMap = decodeMediaEntriesProtobuf(decompressedMedia);
    }
  }

  return {
    ...parsed,
    mediaMap,
    zip,
  };
}

export async function importApkgFile(
  file: File,
  onProgress?: (stage: string, percent: number) => void
): Promise<ImportSummary> {
  onProgress?.('unpacking', 10);
  const buf = await file.arrayBuffer();
  const parsed = await parseApkgBuffer(buf);

  onProgress?.('saving_cards', 35);
  // Preserve existing deck options/IDs (by name) and existing card scheduling progress (by card ID)
  const [existingDecks, existingCards] = await Promise.all([
    storage.getDecks(),
    storage.getCards(),
  ]);
  const existingDeckByName = new Map(existingDecks.map((d) => [d.name, d]));
  const existingDeckById = new Map(existingDecks.map((d) => [d.id, d]));
  const deckIdRemap = new Map<number, number>();

  const mergedDecks = parsed.decks.map((d) => {
    const byId = existingDeckById.get(d.id);
    if (byId) {
      return { ...d, options: byId.options, createdAt: byId.createdAt };
    }
    const byName = existingDeckByName.get(d.name);
    if (byName) {
      deckIdRemap.set(d.id, byName.id);
      return { ...d, id: byName.id, options: byName.options, createdAt: byName.createdAt };
    }
    return d;
  });

  const existingCardById = new Map(existingCards.map((c) => [c.id, c]));
  const mergedCards = parsed.cards.map((c) => {
    const mappedDeckId = deckIdRemap.get(c.deckId) ?? c.deckId;
    const prev = existingCardById.get(c.id);
    if (prev && (prev.reps > 0 || prev.queue !== 0 || prev.marked)) {
      return {
        ...c,
        deckId: mappedDeckId,
        state: prev.state,
        queue: prev.queue,
        due: prev.due,
        ivl: prev.ivl,
        factor: prev.factor,
        reps: prev.reps,
        lapses: prev.lapses,
        stepIndex: prev.stepIndex,
        buriedUntilDay: prev.buriedUntilDay,
        marked: prev.marked,
      };
    }
    return { ...c, deckId: mappedDeckId };
  });

  await storage.putDecks(mergedDecks);
  await storage.putNoteTypes(parsed.noteTypes);
  await storage.putNotes(parsed.notes);
  await storage.putCards(mergedCards);

  const mediaKeys = Object.keys(parsed.mediaMap);
  let mediaAdded = 0;
  if (mediaKeys.length > 0) {
    const batch: { name: string; blob: Blob }[] = [];
    for (let i = 0; i < mediaKeys.length; i++) {
      const zipKey = mediaKeys[i];
      const filename = parsed.mediaMap[zipKey];
      const entry = parsed.zip.file(zipKey);
      if (!entry || !filename) continue;
      const rawBytes = await entry.async('uint8array');
      const data = maybeDecompressZstd(rawBytes);
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      const blob = new Blob([copy.buffer], { type: guessMimeType(filename) });
      batch.push({ name: filename, blob });
      mediaAdded++;

      if (batch.length >= 50 || i === mediaKeys.length - 1) {
        await storage.putMediaBatch(batch.splice(0, batch.length));
        const pct = 40 + Math.round(((i + 1) / mediaKeys.length) * 58);
        onProgress?.('saving_media', pct);
      }
    }
  }

  onProgress?.('done', 100);
  return {
    decksAdded: parsed.decks.length,
    notesAdded: parsed.notes.length,
    cardsAdded: parsed.cards.length,
    mediaAdded,
    primaryDeckName: parsed.decks[0]?.name ?? file.name.replace(/\.apkg$/i, ''),
  };
}
