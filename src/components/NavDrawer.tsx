import React from 'react';
import { BarChart3, Layers, List, Moon, Settings, Upload } from 'lucide-react';
import { Lang, translations } from '../i18n';

export type NavTab = 'decks' | 'browser' | 'stats';

interface NavDrawerProps {
  open: boolean;
  activeTab: NavTab;
  isDark: boolean;
  lang: Lang;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onImport: () => void;
  onOpenSettings: () => void;
  onToggleDark: () => void;
}

export const NavDrawer: React.FC<NavDrawerProps> = ({
  open,
  activeTab,
  isDark,
  lang,
  onClose,
  onNavigate,
  onImport,
  onOpenSettings,
  onToggleDark,
}) => {
  if (!open) return null;
  const t = translations[lang];

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <nav className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <img src="./icon.svg" alt="" width={36} height={36} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{t.appName}</div>
            <div style={{ fontSize: 12, opacity: 0.85 }}>Web PWA</div>
          </div>
        </div>
        <button
          className={`drawer-item ${activeTab === 'decks' ? 'active' : ''}`}
          onClick={() => {
            onNavigate('decks');
            onClose();
          }}
        >
          <Layers size={20} /> {t.decks}
        </button>
        <button
          className={`drawer-item ${activeTab === 'browser' ? 'active' : ''}`}
          onClick={() => {
            onNavigate('browser');
            onClose();
          }}
        >
          <List size={20} /> {t.cardBrowser}
        </button>
        <button
          className={`drawer-item ${activeTab === 'stats' ? 'active' : ''}`}
          onClick={() => {
            onNavigate('stats');
            onClose();
          }}
        >
          <BarChart3 size={20} /> {t.statistics}
        </button>
        <div style={{ height: 1, background: 'var(--border)', margin: '6px 0' }} />
        <button
          className="drawer-item"
          onClick={() => {
            onClose();
            onImport();
          }}
        >
          <Upload size={20} /> {t.importApkg}
        </button>
        <button
          className="drawer-item"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
        >
          <Settings size={20} /> {t.settings}
        </button>
        <button className="drawer-item" onClick={onToggleDark}>
          <Moon size={20} />
          <span style={{ flex: 1 }}>{t.darkMode}</span>
          <span style={{ fontSize: 12, opacity: 0.7 }}>{isDark ? 'ON' : 'OFF'}</span>
        </button>
      </nav>
    </div>
  );
};
