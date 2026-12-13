import { storage } from '../db/storage';

export type AutoSaveStatus =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'needs_permission'
  | 'local_only';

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
  const dateStr = new Date().toISOString().slice(0, 10);
  const suggestedName = includeMedia
    ? `soracards-full-${dateStr}.soracards`
    : `soracards-backup-${dateStr}.json`;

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
                description: 'SoraCards Progress Backup (.json)',
                accept: { 'application/json': ['.json'] },
              },
        ],
      });
      const writable = await handle.createWritable();
      if (includeMedia) {
        const blob = await storage.exportBackupZipBlob();
        await writable.write(blob);
      } else {
        const json = await storage.exportBackupJson();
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

  // iOS Safari / Mobile fallback: Web Share API (Save to Files in any chosen folder) -> <a download>
  const blob = includeMedia
    ? await storage.exportBackupZipBlob()
    : new Blob([await storage.exportBackupJson()], { type: 'application/json' });
  const file = new File([blob], suggestedName, {
    type: includeMedia ? 'application/zip' : 'application/json',
  });

  try {
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'SoraCards Backup' });
      return { fileName: suggestedName, linkedForAutoSave: false };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    // fall through to download
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);
  return { fileName: suggestedName, linkedForAutoSave: false };
}

export async function autoSaveToLinkedFile(): Promise<AutoSaveStatus> {
  const handle = await storage.getSavedFileHandle();
  if (!handle) return 'local_only';
  try {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return 'needs_permission';
    const json = await storage.exportBackupJson();
    const writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
    return 'saved';
  } catch {
    return 'needs_permission';
  }
}

export async function requestLinkedFilePermission(): Promise<boolean> {
  const handle = await storage.getSavedFileHandle();
  if (!handle) return false;
  try {
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') {
      const json = await storage.exportBackupJson();
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}
