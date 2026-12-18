import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Menu,
  MoreVertical,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { Card, DailyDeckCounts, Deck, ReviewLog } from '../types';
import { computeAllDeckDueCounts, getAnkiDayNumber } from '../core/scheduler';
import { Lang, translations } from '../i18n';

interface DeckPickerProps {
  decks: Deck[];
  cards: Card[];
  revlogs: ReviewLog[];
  dailyCounts: Record<number, DailyDeckCounts>;
  lang: Lang;
  onOpenDrawer: () => void;
  onSelectDeck: (deckId: number) => void;
  onImportClick: () => void;
  onLoadDemo: () => void;
  onCreateDeck: (name: string) => void;
  onAddCard: () => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onBrowseDeck: (deckId: number) => void;
  onResetDeck: (deck: Deck) => void;
  onDeleteDeck: (deck: Deck) => void;
  onSaveBackup: () => void;
  unsavedFileChanges: number;
  linkedFileName: string | null;
  autoSaveStatus: string;
  onReconnectFile: () => void;
  onSyncDump: () => void;
  onOpenExtraStudy: (deck: Deck) => void;
}

export const DeckPicker: React.FC<DeckPickerProps> = ({
  decks,
  cards,
  revlogs,
  dailyCounts,
  lang,
  onOpenDrawer,
  onSelectDeck,
  onImportClick,
  onLoadDemo,
  onCreateDeck,
  onAddCard,
  onOpenDeckOptions,
  onBrowseDeck,
  onResetDeck,
  onDeleteDeck,
  onSaveBackup,
  unsavedFileChanges,
  linkedFileName,
  autoSaveStatus,
  onReconnectFile,
  onSyncDump,
  onOpenExtraStudy,
}) => {
  const t = translations[lang];
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [fabOpen, setFabOpen] = useState(false);
  const [menuDeck, setMenuDeck] = useState<{ deck: Deck; x: number; y: number } | null>(
    null
  );

  const sortedDecks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...decks].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return list;
    return list.filter((d) => d.name.toLowerCase().includes(q));
  }, [decks, query]);

  const deckNamesSet = useMemo(() => new Set(decks.map((d) => d.name)), [decks]);

  const parentsWithChildren = useMemo(() => {
    const set = new Set<string>();
    for (const d of decks) {
      const parts = d.name.split('::');
      for (let i = 1; i < parts.length; i++) {
        set.add(parts.slice(0, i).join('::'));
      }
    }
    return set;
  }, [decks]);

  const dueCountsMap = useMemo(
    () => computeAllDeckDueCounts(decks, cards, dailyCounts),
    [decks, cards, dailyCounts]
  );

  const visibleDecks = useMemo(() => {
    if (query.trim()) return sortedDecks;
    return sortedDecks.filter((d) => {
      const parts = d.name.split('::');
      for (let i = 1; i < parts.length; i++) {
        const ancestor = parts.slice(0, i).join('::');
        if (deckNamesSet.has(ancestor) && !expanded.has(ancestor)) return false;
      }
      return true;
    });
  }, [sortedDecks, expanded, deckNamesSet, query]);

  const toggleExpand = (e: React.MouseEvent, name: string) => {
    e.stopPropagation();
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const todayDay = getAnkiDayNumber();
  const todayStats = useMemo(() => {
    const logs = revlogs.filter((r) => r.dayNum === todayDay);
    const totalMs = logs.reduce((s, r) => s + r.timeMs, 0);
    return { count: logs.length, mins: Math.round(totalMs / 60_000) };
  }, [revlogs, todayDay]);

  const handleCreateDeckClick = () => {
    setFabOpen(false);
    const name = window.prompt(t.deckNamePrompt);
    if (name && name.trim()) {
      onCreateDeck(name.trim());
    }
  };

  return (
    <>
      <header className="appbar">
        <button className="icon-btn" onClick={onOpenDrawer} aria-label="Menu">
          <Menu size={22} />
        </button>
        {searchOpen ? (
          <input
            autoFocus
            className="input appbar-search"
            placeholder={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : (
          <div className="appbar-title">{t.appName}</div>
        )}
        <button
          className="icon-btn"
          onClick={() => {
            setSearchOpen((v) => !v);
            setQuery('');
          }}
          aria-label="Search"
        >
          {searchOpen ? <X size={21} /> : <Search size={21} />}
        </button>
        <button
          className="icon-btn icon-btn-badge"
          onClick={onSyncDump}
          aria-label={t.syncDump}
          title={t.syncDump}
        >
          <RefreshCw size={20} />
          {unsavedFileChanges > 0 && <span className="sync-dot" />}
        </button>
        <button className="icon-btn" onClick={onImportClick} aria-label={t.importApkg}>
          <Upload size={21} />
        </button>
      </header>

      <div
        className="deck-list-scroll"
        onClick={() => {
          setMenuDeck(null);
          setFabOpen(false);
        }}
      >
        {decks.length === 0 ? (
          <div className="empty-state">
            <h2 style={{ margin: 0, fontSize: 20 }}>{t.noDecksTitle}</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', maxWidth: 360, lineHeight: 1.5 }}>
              {t.noDecksDesc}
            </p>
            <button className="btn-primary" onClick={onImportClick}>
              <Download size={18} />
              {t.importButton}
            </button>
            <button className="btn-secondary" onClick={onLoadDemo}>
              <Sparkles size={17} />
              {t.loadDemo}
            </button>
            <div className="ios-hint-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 4 }}>
                <Smartphone size={18} color="var(--primary)" />
                <span>{t.iosHintTitle}</span>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {t.iosHintDesc}
              </div>
            </div>
          </div>
        ) : (
          visibleDecks.map((deck) => {
            const parts = deck.name.split('::');
            const depth = parts.filter((_, i) =>
              i === 0 ? false : deckNamesSet.has(parts.slice(0, i).join('::'))
            ).length;
            const shortName = parts[parts.length - 1];
            const counts = dueCountsMap.get(deck.id) ?? { newCount: 0, learnCount: 0, reviewCount: 0 };
            const hasSub = parentsWithChildren.has(deck.name);
            const isExpanded = expanded.has(deck.name);

            return (
              <div
                key={deck.id}
                className="deck-row"
                style={{ paddingLeft: 10 + depth * 18 }}
                onClick={() => onSelectDeck(deck.id)}
              >
                {hasSub ? (
                  <button
                    className="deck-chevron"
                    style={{ width: 36, height: 36 }}
                    onClick={(e) => toggleExpand(e, deck.name)}
                    aria-label="Toggle subdecks"
                  >
                    {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </button>
                ) : (
                  <span style={{ width: 12 }} />
                )}
                <span className="deck-name">{shortName}</span>
                <div className="deck-counts">
                  <span className={`cnt-new ${counts.newCount === 0 ? 'cnt-zero' : ''}`}>
                    {counts.newCount}
                  </span>
                  <span className={`cnt-learn ${counts.learnCount === 0 ? 'cnt-zero' : ''}`}>
                    {counts.learnCount}
                  </span>
                  <span className={`cnt-review ${counts.reviewCount === 0 ? 'cnt-zero' : ''}`}>
                    {counts.reviewCount}
                  </span>
                </div>
                <button
                  className="icon-btn"
                  style={{ width: 34, height: 34, color: 'var(--text-secondary)' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMenuDeck({
                      deck,
                      x: Math.min(rect.right - 190, window.innerWidth - 200),
                      y: Math.max(56, Math.min(rect.bottom + 4, window.innerHeight - 260)),
                    });
                  }}
                  aria-label="Deck options"
                >
                  <MoreVertical size={18} />
                </button>
              </div>
            );
          })
        )}
      </div>

      {menuDeck && (
        <div
          className="menu-popover"
          style={{ left: Math.max(8, menuDeck.x), top: Math.max(8, menuDeck.y) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="menu-item"
            onClick={() => {
              const d = menuDeck.deck;
              setMenuDeck(null);
              onOpenExtraStudy(d);
            }}
          >
            {t.extraLessonMenu}
          </button>
          <button
            className="menu-item"
            onClick={() => {
              const d = menuDeck.deck;
              setMenuDeck(null);
              onOpenDeckOptions(d);
            }}
          >
            {t.deckOptions}
          </button>
          <button
            className="menu-item"
            onClick={() => {
              const d = menuDeck.deck;
              setMenuDeck(null);
              onBrowseDeck(d.id);
            }}
          >
            {t.browseCards}
          </button>
          <button
            className="menu-item"
            onClick={() => {
              const d = menuDeck.deck;
              setMenuDeck(null);
              if (window.confirm(t.confirmResetDeck(d.name))) onResetDeck(d);
            }}
          >
            {t.resetProgress}
          </button>
          <button
            className="menu-item danger"
            onClick={() => {
              const d = menuDeck.deck;
              setMenuDeck(null);
              if (window.confirm(t.confirmDeleteDeck(d.name))) onDeleteDeck(d);
            }}
          >
            {t.deleteDeck}
          </button>
        </div>
      )}

      <div className="fab-wrap">
        {fabOpen && (
          <>
            <button className="fab-menu-item" onClick={() => { setFabOpen(false); onImportClick(); }}>
              <Upload size={17} /> {t.importApkg}
            </button>
            <button className="fab-menu-item" onClick={handleCreateDeckClick}>
              <Plus size={17} /> {t.createDeck}
            </button>
            <button className="fab-menu-item" onClick={() => { setFabOpen(false); onAddCard(); }}>
              <Plus size={17} /> {t.addCard}
            </button>
          </>
        )}
        <button className="fab" onClick={() => setFabOpen((v) => !v)} aria-label="Actions">
          {fabOpen ? <X size={24} /> : <Plus size={24} />}
        </button>
      </div>

      <footer className="deck-footer" style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
        <div>{t.studiedToday(todayStats.count, todayStats.mins)}</div>
        {autoSaveStatus === 'needs_permission' ? (
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', minHeight: 32, fontSize: 12 }}
            onClick={onReconnectFile}
          >
            <Save size={14} /> {t.reconnectFileAccess}
          </button>
        ) : linkedFileName && autoSaveStatus === 'saved' ? (
          <div style={{ fontSize: 12, color: 'var(--count-review)' }}>
            {t.autoSavedToFile(linkedFileName)}
          </div>
        ) : unsavedFileChanges > 0 ? (
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', minHeight: 32, fontSize: 12 }}
            onClick={onSaveBackup}
          >
            <Save size={14} /> {t.unsavedFileChanges(unsavedFileChanges)}
          </button>
        ) : null}
      </footer>
    </>
  );
};
