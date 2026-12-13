import React, { useRef } from 'react';
import { FolderOpen, HardDrive, Play, RefreshCw, Save } from 'lucide-react';
import { Lang, translations } from '../i18n';

interface StartupScreenProps {
  lang: Lang;
  decksCount: number;
  cardsCount: number;
  linkedFileName: string | null;
  askOnStart: boolean;
  onToggleAskOnStart: (val: boolean) => void;
  onLoadLinkedDump: () => void;
  onPickBackupFile: () => void;
  onFallbackBackupFile: (file: File) => void;
  onChooseSaveLocation: () => void;
  onContinue: () => void;
}

export const StartupScreen: React.FC<StartupScreenProps> = ({
  lang,
  decksCount,
  cardsCount,
  linkedFileName,
  askOnStart,
  onToggleAskOnStart,
  onLoadLinkedDump,
  onPickBackupFile,
  onFallbackBackupFile,
  onChooseSaveLocation,
  onContinue,
}) => {
  const t = translations[lang];
  const fileRef = useRef<HTMLInputElement>(null);
  const hasNativePicker =
    typeof window !== 'undefined' && 'showOpenFilePicker' in window;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '24px 20px calc(24px + env(safe-area-inset-bottom))',
        gap: 18,
      }}
    >
      {/* Open iOS Files directly without Photo Library / Camera */}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,application/octet-stream,application/zip,.json,.soracards,.zip"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFallbackBackupFile(f);
        }}
      />

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 }}>
        <img src="./icon.svg" alt="SoraCards" width={72} height={72} />
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t.startupTitle}</h1>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', maxWidth: 380, lineHeight: 1.5 }}>
          {t.startupDesc}
        </p>
      </div>

      <div
        className="stat-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          maxWidth: 420,
          width: '100%',
          margin: '0 auto',
        }}
      >
        <HardDrive size={24} color="var(--primary)" style={{ flexShrink: 0 }} />
        <div style={{ fontSize: 14, lineHeight: 1.4 }}>
          <div style={{ fontWeight: 600 }}>
            {decksCount > 0
              ? t.startupLocalSummary(decksCount, cardsCount)
              : t.startupEmptyLocal}
          </div>
          {linkedFileName && (
            <div style={{ fontSize: 12, color: 'var(--count-review)', marginTop: 2 }}>
              {t.autoSavedToFile(linkedFileName)}
            </div>
          )}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          maxWidth: 420,
          width: '100%',
          margin: '0 auto',
        }}
      >
        {linkedFileName && (
          <button className="btn-primary" onClick={onLoadLinkedDump}>
            <RefreshCw size={18} />
            {t.loadLinkedDump(linkedFileName)}
          </button>
        )}

        <button
          className={linkedFileName ? 'btn-secondary' : 'btn-primary'}
          onClick={onChooseSaveLocation}
        >
          <Save size={18} />
          {t.chooseSaveLocation}
        </button>

        <button
          className="btn-secondary"
          onClick={() => {
            if (hasNativePicker) onPickBackupFile();
            else fileRef.current?.click();
          }}
        >
          <FolderOpen size={18} />
          {t.chooseBackupFile}
        </button>

        <button className="btn-secondary" onClick={onContinue}>
          <Play size={18} />
          {decksCount > 0 ? t.continueLocal : t.startFresh}
        </button>
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          fontSize: 13,
          color: 'var(--text-secondary)',
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={askOnStart}
          onChange={(e) => onToggleAskOnStart(e.target.checked)}
        />
        <span>{t.askBackupOnStart}</span>
      </label>
    </div>
  );
};
