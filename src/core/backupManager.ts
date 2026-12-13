import { storage } from '../db/storage';

export type AutoSaveStatus =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'needs_permission'
  | 'local_only';

export const BACKUP_JSON_NAME = 'soracards-backup.json';
export const BACKUP_FULL_NAME = 'soracards-backup.soracards';

let cachedBackupJson: string | null = null;

export function supportsFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showSaveFilePicker' in window &&
    'showOpenFilePicker' in window
  );
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

async function writeOpfsDump(json: string): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(BACKUP_JSON_NAME, { create: true });
    const writable = await fh.createWritable();
    await writable.write(json);
    await writable.close();
  } catch {
    // OPFS may be unavailable in private browsing or older browsers
  }
}

export async function refreshBackupCache(): Promise<string> {
  const json = await storage.exportBackupJson();
  cachedBackupJson = json;
  await writeOpfsDump(json);
  return json;
}

export async function loadFromLinkedFileAuto(): Promise<{
  status: 'no_handle' | 'loaded' | 'needs_permission';
  fileName?: string;
  summary?: { decksCount: number; cardsCount: number; mediaCount: number };
}> {
  const handle = await storage.getSavedFileHandle();
  if (!handle) return { status: 'no_handle' };
  try {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      return { status: 'needs_permission', fileName: handle.name || BACKUP_JSON_NAME };
    }
    const file: File = await handle.getFile();
    if (file.size === 0) {
      return { status: 'needs_permission', fileName: handle.name || BACKUP_JSON_NAME };
    }
    const summary = await storage.importBackupFile(file);
    await refreshBackupCache();
    return { status: 'loaded', fileName: file.name, summary };
  } catch {
    return { status: 'needs_permission', fileName: handle.name || BACKUP_JSON_NAME };
  }
}

export async function loadFromLinkedFileWithGesture(): Promise<{
  fileName: string;
  summary: { decksCount: number; cardsCount: number; mediaCount: number };
} | null> {
  const handle = await storage.getSavedFileHandle();
  if (!handle) return null;
  const perm = await handle.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') return null;
  const file: File = await handle.getFile();
  const summary = await storage.importBackupFile(file);
  await refreshBackupCache();
  return { fileName: file.name, summary };
}

export async function pickOpenBackupFile(): Promise<{
  fileName: string;
  linkedForAutoSave: boolean;
  summary: { decksCount: number; cardsCount: number; mediaCount: number };
} | null> {
  if (!supportsFileSystemAccess()) return null;
  try {
    const [handle] = await (window as any).showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'SoraCards Backup (.json, .soracards)',
          accept: {
            'application/json': ['.json'],
            'application/zip': ['.soracards', '.zip'],
          },
        },
      ],
    });
    if (!handle) return null;
    const file: File = await handle.getFile();
    const summary = await storage.importBackupFile(file);
    await refreshBackupCache();
    let linkedForAutoSave = false;
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const perm = await handle.requestPermission({ mode: 'readwrite' });
        if (perm === 'granted') {
          await storage.saveFileHandle(handle);
          linkedForAutoSave = true;
        }
      } catch {
        // read-only handle
      }
    }
    return { fileName: file.name, linkedForAutoSave, summary };
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
}

export async function chooseSaveLocationAndSave(
  includeMedia = false
): Promise<{ fileName: string; linkedForAutoSave: boolean } | null> {
  const suggestedName = includeMedia ? BACKUP_FULL_NAME : BACKUP_JSON_NAME;

  if (supportsFileSystemAccess()) {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName,
        types: [
          includeMedia
            ? {
                description: 'SoraCards Full Backup (.soracards)',
                accept: { 'application/zip': ['.soracards'] },
              }
            : {
                description: 'SoraCards Dump (.json)',
                accept: { 'application/json': ['.json'] },
              },
        ],
      });
      const writable = await handle.createWritable();
      if (includeMedia) {
        const blob = await storage.exportBackupZipBlob();
        await writable.write(blob);
      } else {
        const json = await refreshBackupCache();
        await writable.write(json);
      }
      await writable.close();

      let linkedForAutoSave = false;
      if (!includeMedia) {
        await storage.saveFileHandle(handle);
        linkedForAutoSave = true;
      }
      return { fileName: handle.name || suggestedName, linkedForAutoSave };
    } catch (err: any) {
      if (err?.name === 'AbortError') return null;
      throw err;
    }
  }

  // iOS Safari / Mobile: use cached JSON synchronously so navigator.share keeps user gesture
  // and pass ONLY `files` (no `title`/`text`) so iOS never creates a 2nd file.
  let file: File;
  let blob: Blob;
  if (includeMedia) {
    blob = await storage.exportBackupZipBlob();
    file = new File([blob], suggestedName, { type: 'application/zip' });
  } else {
    const json = cachedBackupJson ?? (await refreshBackupCache());
    blob = new Blob([json], { type: 'application/json' });
    file = new File([json], suggestedName, { type: 'application/json' });
  }

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return { fileName: suggestedName, linkedForAutoSave: false };
    } catch (err: any) {
      if (err?.name === 'AbortError') return null;
      throw err;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);
  return { fileName: suggestedName, linkedForAutoSave: false };
}

export async function syncToLinkedFileNow(
  allowPrompt = false
): Promise<{ status: AutoSaveStatus; fileName?: string }> {
  const handle = await storage.getSavedFileHandle();
  if (!handle) {
    if (!allowPrompt) {
      await refreshBackupCache();
      return { status: 'local_only' };
    }
    const chosen = await chooseSaveLocationAndSave(false);
    if (!chosen) return { status: 'local_only' };
    return {
      status: chosen.linkedForAutoSave ? 'saved' : 'local_only',
      fileName: chosen.fileName,
    };
  }

  try {
    let perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && allowPrompt) {
      perm = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') {
      await refreshBackupCache();
      return { status: 'needs_permission', fileName: handle.name || BACKUP_JSON_NAME };
    }
    const json = await refreshBackupCache();
    const writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
    return { status: 'saved', fileName: handle.name || BACKUP_JSON_NAME };
  } catch {
    return { status: 'needs_permission', fileName: handle.name || BACKUP_JSON_NAME };
  }
}

export async function autoSaveToLinkedFile(): Promise<AutoSaveStatus> {
  const res = await syncToLinkedFileNow(false);
  return res.status;
}

export async function requestLinkedFilePermission(): Promise<boolean> {
  const res = await syncToLinkedFileNow(true);
  return res.status === 'saved';
}
