import React, { useRef } from 'react';
import { AppSettings } from '../types';
import { translations } from '../i18n';
import { storage } from '../db/storage';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdate: (s: AppSettings) => void;
  onClose: () => void;
  onDataChanged: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdate,
  onClose,
  onDataChanged,
}) => {
  const t = translations[settings.language];
  const backupInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    const json = await storage.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ankidroid-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await storage.importBackupJson(text);
      await onDataChanged();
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

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <input
            type="checkbox"
            checked={settings.showRemainingCounts}
            onChange={(e) =>
              onUpdate({ ...settings, showRemainingCounts: e.target.checked })
            }
          />
          <span>{t.showRemaining}</span>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button className="btn-secondary" onClick={handleExport}>
            {t.backupExport}
          </button>
          <button
            className="btn-secondary"
            onClick={() => backupInputRef.current?.click()}
          >
            {t.backupRestore}
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={handleRestore}
          />
          <button
            className="btn-secondary"
            style={{ color: 'var(--count-learn)' }}
            onClick={async () => {
              if (window.confirm(t.confirmClearAll)) {
                await storage.clearAllData();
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
