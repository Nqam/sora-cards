import React, { useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppSettings } from '../types';
import { translations } from '../i18n';
import { storage } from '../db/storage';
import {
  chooseSaveLocationAndSave,
  pickOpenBackupFile,
  supportsFileSystemAccess,
} from '../core/backupManager';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdate: (s: AppSettings) => void;
  onClose: () => void;
  onDataChanged: () => Promise<void>;
  onLinkedFileChanged: (name: string | null) => void;
  onShowToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdate,
  onClose,
  onDataChanged,
  onLinkedFileChanged,
  onShowToast,
}) => {
  const t = translations[settings.language];
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [updating, setUpdating] = useState(false);

  const handleUpdateApp = async () => {
    setUpdating(true);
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
  };

  const handleSaveJson = async () => {
    try {
      const res = await chooseSaveLocationAndSave(false);
      if (res) {
        if (res.linkedForAutoSave) onLinkedFileChanged(res.fileName);
        onShowToast(t.backupSavedToast(res.fileName));
      }
    } catch (err) {
      alert(String(err));
    }
  };

  const handleSaveFullZip = async () => {
    try {
      const res = await chooseSaveLocationAndSave(true);
      if (res) {
        onShowToast(t.backupSavedToast(res.fileName));
      }
    } catch (err) {
      alert(String(err));
    }
  };

  const handleRestoreClick = async () => {
    if (supportsFileSystemAccess()) {
      try {
        const res = await pickOpenBackupFile();
        if (res) {
          if (res.linkedForAutoSave) onLinkedFileChanged(res.fileName);
          await onDataChanged();
          onShowToast(t.backupLoaded(res.summary.decksCount, res.summary.cardsCount));
          onClose();
        }
      } catch (err) {
        alert(String(err));
      }
    } else {
      backupInputRef.current?.click();
    }
  };

  const handleRestoreFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const summary = await storage.importBackupFile(file);
      await onDataChanged();
      onShowToast(t.backupLoaded(summary.decksCount, summary.cardsCount));
      onClose();
    } catch (err) {
      alert(String(err));
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">{t.settings}</h3>

        <div className="field-group">
          <label className="field-label">{t.themeLabel}</label>
          <select
            className="select"
            value={settings.theme}
            onChange={(e) =>
              onUpdate({ ...settings, theme: e.target.value as AppSettings['theme'] })
            }
          >
            <option value="system">{t.themeSystem}</option>
            <option value="light">{t.themeLight}</option>
            <option value="dark">{t.themeDark}</option>
          </select>
        </div>

        <div className="field-group">
          <label className="field-label">{t.languageLabel}</label>
          <select
            className="select"
            value={settings.language}
            onChange={(e) =>
              onUpdate({ ...settings, language: e.target.value as 'ru' | 'en' })
            }
          >
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <input
            type="checkbox"
            checked={settings.autoPlayAudio}
            onChange={(e) => onUpdate({ ...settings, autoPlayAudio: e.target.checked })}
          />
          <span>{t.autoPlayAudio}</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <input
            type="checkbox"
            checked={settings.showTimer}
            onChange={(e) => onUpdate({ ...settings, showTimer: e.target.checked })}
          />
          <span>{t.showTimer}</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <input
            type="checkbox"
            checked={settings.showRemainingCounts}
            onChange={(e) =>
              onUpdate({ ...settings, showRemainingCounts: e.target.checked })
            }
          />
          <span>{t.showRemaining}</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <input
            type="checkbox"
            checked={settings.askBackupOnStart !== false}
            onChange={(e) =>
              onUpdate({ ...settings, askBackupOnStart: e.target.checked })
            }
          />
          <span>{t.askBackupOnStart}</span>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button className="btn-secondary" onClick={handleSaveJson}>
            {t.saveBackupNow} (.json)
          </button>
          <button className="btn-secondary" onClick={handleSaveFullZip}>
            {t.saveFullBackup}
          </button>
          <button className="btn-secondary" onClick={handleRestoreClick}>
            {t.backupRestore}
          </button>
          <button
            className="btn-secondary"
            disabled={updating}
            onClick={handleUpdateApp}
          >
            <RefreshCw size={16} />
            {updating ? t.updatingApp : `${t.updateApp} (v1.4.0)`}
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept="application/json,application/octet-stream,application/zip,.json,.soracards,.zip"
            hidden
            onChange={handleRestoreFallback}
          />
          <button
            className="btn-secondary"
            style={{ color: 'var(--count-learn)' }}
            onClick={async () => {
              if (window.confirm(t.confirmClearAll)) {
                await storage.clearAllData();
                onLinkedFileChanged(null);
                await onDataChanged();
                onClose();
              }
            }}
          >
            {t.clearAll}
          </button>
        </div>

        <div className="modal-actions">
          <button className="btn-primary" onClick={onClose}>
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
};
