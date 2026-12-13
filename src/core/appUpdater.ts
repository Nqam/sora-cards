import { APP_VERSION } from '../version';

export async function checkForNewVersion(): Promise<string | null> {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.version && String(data.version) !== APP_VERSION) {
      return String(data.version);
    }
  } catch {
    // offline or unreachable
  }
  return null;
}

export async function performAppUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (r) => {
          await r.update().catch(() => {});
          await r.unregister().catch(() => {});
        })
      );
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore and reload
  }
  window.location.reload();
}
