import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppSettings,
  Card,
  DailyDeckCounts,
  Deck,
  DeckOptions,
  DEFAULT_DECK_OPTIONS,
  DEFAULT_SETTINGS,
  Note,
  NoteType,
  ReviewLog,
} from './types';
import { storage } from './db/storage';
import { loadDemoDeck } from './core/demoDeck';
import { getAnkiDayNumber, getRemainingAvailableBeyondLimit } from './core/scheduler';
import {
  AutoSaveStatus,
  autoSaveToLinkedFile,
  chooseSaveLocationAndSave,
  loadFromLinkedFileAuto,
  loadFromLinkedFileWithGesture,
  pickOpenBackupFile,
  refreshBackupCache,
  requestLinkedFilePermission,
  requestPersistentStorage,
  syncToLinkedFileNow,
} from './core/backupManager';
import { checkForNewVersion, performAppUpdate } from './core/appUpdater';
import { translations } from './i18n';
import { StartupScreen } from './components/StartupScreen';
import { DeckPicker } from './components/DeckPicker';
import { Reviewer } from './components/Reviewer';
import { NavDrawer, NavTab } from './components/NavDrawer';
import { CardBrowser } from './components/CardBrowser';
import { StatsView } from './components/StatsView';
import { DeckOptionsModal } from './components/DeckOptionsModal';
import { AddCardModal } from './components/AddCardModal';
import { SettingsModal } from './components/SettingsModal';

export function App() {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteType[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [revlogs, setRevlogs] = useState<ReviewLog[]>([]);
  const [dailyCounts, setDailyCounts] = useState<Record<number, DailyDeckCounts>>({});
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  );

  const [initialized, setInitialized] = useState(false);
  const [showStartup, setShowStartup] = useState(false);
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>('idle');
  const [unsavedFileChanges, setUnsavedFileChanges] = useState(0);

  const [activeDeckId, setActiveDeckId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('decks');
  const [browserDeckId, setBrowserDeckId] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [optionsDeck, setOptionsDeck] = useState<Deck | null>(null);
  const [extraStudyDeck, setExtraStudyDeck] = useState<Deck | null>(null);
  const [extraDeckCountInput, setExtraDeckCountInput] = useState('10');
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importState, setImportState] = useState<{
    active: boolean;
    stage: string;
    percent: number;
  }>({ active: false, stage: '', percent: 0 });
  const [toast, setToast] = useState<string | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastVersionCheckRef = useRef(0);

  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && systemDark);
  const t = translations[settings.language];

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    const meta = document.getElementById('theme-color-meta');
    if (meta) meta.setAttribute('content', isDark ? '#1f2937' : '#2196F3');
  }, [isDark]);

  const loadAll = useCallback(async () => {
    const [d, nt, n, c, r, dc, s, handle] = await Promise.all([
      storage.getDecks(),
      storage.getNoteTypes(),
      storage.getNotes(),
      storage.getCards(),
      storage.getRevlogs(),
      storage.getDailyCounts(),
      storage.getSettings(),
      storage.getSavedFileHandle(),
    ]);
    setDecks(d);
    setNoteTypes(nt);
    setNotes(n);
    setCards(c);
    setRevlogs(r);
    setDailyCounts(dc);
    setSettings(s);
    if (handle?.name) setLinkedFileName(handle.name);
    refreshBackupCache().catch(() => {});
    return s;
  }, []);

  useEffect(() => {
    requestPersistentStorage();
    (async () => {
      let s = await loadAll();
      const autoLoad = await loadFromLinkedFileAuto();
      if (autoLoad.status === 'loaded') {
        s = await loadAll();
        setAutoSaveStatus('saved');
        if (autoLoad.fileName) setLinkedFileName(autoLoad.fileName);
        if (autoLoad.summary) {
          showToast(
            translations[s.language].backupLoaded(
              autoLoad.summary.decksCount,
              autoLoad.summary.cardsCount
            )
          );
        }
      } else if (autoLoad.status === 'needs_permission') {
        setAutoSaveStatus('needs_permission');
        if (autoLoad.fileName) setLinkedFileName(autoLoad.fileName);
      }
      const alreadyEntered = sessionStorage.getItem('soracards_session_started') === '1';
      if (!alreadyEntered && s.askBackupOnStart !== false) {
        setShowStartup(true);
      }
      setInitialized(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAll]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  const scheduleAutoSave = useCallback(() => {
    setUnsavedFileChanges((c) => c + 1);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      const status = await autoSaveToLinkedFile();
      setAutoSaveStatus(status);
      if (status === 'saved') {
        setUnsavedFileChanges(0);
      }
    }, 2500);
  }, []);

  useEffect(() => {
    const runVersionCheck = () => {
      const now = Date.now();
      if (now - lastVersionCheckRef.current < 5 * 60_000) return;
      lastVersionCheckRef.current = now;
      checkForNewVersion().then((v) => {
        if (v) setAvailableVersion(v);
      });
    };
    runVersionCheck();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        autoSaveToLinkedFile().then((status) => {
          setAutoSaveStatus(status);
          if (status === 'saved') setUnsavedFileChanges(0);
        });
      } else if (document.visibilityState === 'visible') {
        runVersionCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const enterApp = () => {
    sessionStorage.setItem('soracards_session_started', '1');
    setShowStartup(false);
  };

  const handleSaveBackupNow = async () => {
    try {
      const res = await chooseSaveLocationAndSave(false);
      if (res) {
        if (res.linkedForAutoSave) {
          setLinkedFileName(res.fileName);
          setAutoSaveStatus('saved');
        }
        setUnsavedFileChanges(0);
        showToast(t.backupSavedToast(res.fileName));
      }
    } catch (err) {
      alert(String(err));
    }
  };

  const handleReconnectFile = async () => {
    const ok = await requestLinkedFilePermission();
    if (ok) {
      setAutoSaveStatus('saved');
      setUnsavedFileChanges(0);
      if (linkedFileName) showToast(t.autoSavedToFile(linkedFileName));
    }
  };

  const handleSyncDump = async () => {
    try {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const res = await syncToLinkedFileNow(true);
      setAutoSaveStatus(res.status);
      if (res.fileName) {
        setLinkedFileName(res.fileName);
        setUnsavedFileChanges(0);
        showToast(t.dumpSyncedToast(res.fileName));
      }
    } catch (err) {
      alert(String(err));
    }
  };

  const handleLessonComplete = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const res = await syncToLinkedFileNow(false);
    setAutoSaveStatus(res.status);
    if (res.status === 'saved') {
      setUnsavedFileChanges(0);
      showToast(t.lessonSavedToast);
    }
  }, [t.lessonSavedToast]);

  const handleFlushAutoSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const res = await syncToLinkedFileNow(false);
    setAutoSaveStatus(res.status);
    if (res.status === 'saved') {
      setUnsavedFileChanges(0);
    }
  }, []);

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportState({ active: true, stage: 'unpacking', percent: 5 });
    try {
      const { importApkgFile } = await import('./core/apkgImporter');
      const summary = await importApkgFile(file, (stage, percent) => {
        setImportState({ active: true, stage, percent });
      });
      await loadAll();
      scheduleAutoSave();
      showToast(
        t.importSuccess(summary.decksAdded, summary.cardsAdded, summary.mediaAdded)
      );
    } catch (err) {
      console.error(err);
      alert(`${t.importError}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportState({ active: false, stage: '', percent: 0 });
    }
  };

  const handleLoadDemo = async () => {
    await loadDemoDeck();
    await loadAll();
    scheduleAutoSave();
  };

  const handleCreateDeck = async (name: string) => {
    const existingByName = new Map(decks.map((d) => [d.name, d]));
    const parts = name.split('::').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return;
    const toCreate: Deck[] = [];
    let nextId = Date.now();
    for (let i = 1; i <= parts.length; i++) {
      const fullName = parts.slice(0, i).join('::');
      if (!existingByName.has(fullName)) {
        const d: Deck = {
          id: nextId++,
          name: fullName,
          options: { ...DEFAULT_DECK_OPTIONS },
          createdAt: Date.now(),
        };
        toCreate.push(d);
        existingByName.set(fullName, d);
      }
    }
    if (toCreate.length > 0) {
      await storage.putDecks(toCreate);
      await loadAll();
      scheduleAutoSave();
    }
  };

  const handleAddCard = async (deckId: number, front: string, back: string) => {
    let basicNt = noteTypes.find((nt) => nt.name === 'Basic (Web)');
    if (!basicNt) {
      basicNt = {
        id: 880001,
        name: 'Basic (Web)',
        isCloze: false,
        css: '.card { font-family: -apple-system, sans-serif; font-size: 22px; text-align: center; }',
        fields: ['Front', 'Back'],
        templates: [
          {
            name: 'Card 1',
            ord: 0,
            qfmt: '{{Front}}',
            afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
          },
        ],
      };
      await storage.putNoteTypes([basicNt]);
    }
    const now = Date.now();
    const note: Note = { id: now, modelId: basicNt.id, fields: [front, back], tags: [] };
    const card: Card = {
      id: now + 1,
      noteId: note.id,
      deckId,
      ord: 0,
      state: 0,
      queue: 0,
      due: cards.length + 1,
      ivl: 0,
      factor: 2500,
      reps: 0,
      lapses: 0,
      stepIndex: 0,
    };
    await storage.putNote(note);
    await storage.putCard(card);
    await loadAll();
    scheduleAutoSave();
    showToast(t.cardAdded);
  };

  const handleCardReviewed = async (
    updatedCard: Card,
    log: ReviewLog,
    newCounts: Record<number, DailyDeckCounts>
  ) => {
    setCards((prev) => prev.map((c) => (c.id === updatedCard.id ? updatedCard : c)));
    setRevlogs((prev) => [...prev, log]);
    setDailyCounts(newCounts);
    await Promise.all([
      storage.putCard(updatedCard),
      storage.putRevlog(log),
      storage.saveDailyCounts(newCounts),
    ]);
    scheduleAutoSave();
  };

  const handleUndoReview = async (
    prevCard: Card,
    logId: number,
    prevCounts: Record<number, DailyDeckCounts>
  ) => {
    setCards((prev) => prev.map((c) => (c.id === prevCard.id ? prevCard : c)));
    setRevlogs((prev) => prev.filter((r) => r.id !== logId));
    setDailyCounts(prevCounts);
    await Promise.all([
      storage.putCard(prevCard),
      storage.deleteRevlog(logId),
      storage.saveDailyCounts(prevCounts),
    ]);
    scheduleAutoSave();
  };

  const handleUpdateCard = async (updated: Card) => {
    setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    await storage.putCard(updated);
    scheduleAutoSave();
  };

  const handleSaveDeckOptions = async (deckId: number, options: DeckOptions) => {
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return;
    const updated = { ...deck, options };
    await storage.putDeck(updated);
    setDecks((prev) => prev.map((d) => (d.id === deckId ? updated : d)));
    scheduleAutoSave();
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await storage.saveSettings(next);
  };

  const handleAddExtraCards = useCallback(
    async (targetDeckId: number, addNew: number, addReview: number) => {
      const todayDay = getAnkiDayNumber();
      const nextCounts = { ...dailyCounts };
      const targetIds = new Set<number>([targetDeckId]);
      const deckObj = decks.find((d) => d.id === targetDeckId);
      if (deckObj) {
        const parts = deckObj.name.split('::');
        for (let i = 1; i < parts.length; i++) {
          const ancName = parts.slice(0, i).join('::');
          const anc = decks.find((d) => d.name === ancName);
          if (anc) targetIds.add(anc.id);
        }
      }
      for (const did of targetIds) {
        const prev = nextCounts[did];
        const isToday = Boolean(prev && prev.dayNum === todayDay);
        nextCounts[did] = {
          dayNum: todayDay,
          newStudied: isToday ? prev.newStudied : 0,
          reviewStudied: isToday ? prev.reviewStudied : 0,
          extraNew: (isToday ? prev.extraNew ?? 0 : 0) + addNew,
          extraReview: (isToday ? prev.extraReview ?? 0 : 0) + addReview,
        };
      }
      setDailyCounts(nextCounts);
      await storage.saveDailyCounts(nextCounts);
      scheduleAutoSave();
      showToast(t.extraCardsAddedToast(addNew + addReview));
    },
    [dailyCounts, decks, scheduleAutoSave, t]
  );

  if (!initialized) return null;

  return (
    <div className="app-shell">
      {/* application/octet-stream + .apkg opens iOS Files directly without Photo Library / Camera */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/octet-stream,application/zip,.apkg,.colpkg"
        hidden
        onChange={handleImportChange}
      />

      {availableVersion && !updateBannerDismissed && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: 'calc(8px + env(safe-area-inset-top)) 12px 8px',
            background: '#1565c0',
            color: '#fff',
            fontSize: 13,
            fontWeight: 500,
            zIndex: 40,
          }}
        >
          <span style={{ flex: 1 }}>{t.newVersionAvailable(availableVersion)}</span>
          <button
            onClick={() => performAppUpdate()}
            style={{
              border: 'none',
              borderRadius: 6,
              padding: '5px 10px',
              background: '#fff',
              color: '#1565c0',
              fontWeight: 600,
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {t.updateNow}
          </button>
          <button
            onClick={() => setUpdateBannerDismissed(true)}
            aria-label={t.close}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#fff',
              fontSize: 16,
              cursor: 'pointer',
              padding: '0 4px',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {showStartup ? (
        <StartupScreen
          lang={settings.language}
          decksCount={decks.length}
          cardsCount={cards.length}
          linkedFileName={linkedFileName}
          askOnStart={settings.askBackupOnStart !== false}
          onToggleAskOnStart={(val) =>
            handleUpdateSettings({ ...settings, askBackupOnStart: val })
          }
          onLoadLinkedDump={async () => {
            try {
              const res = await loadFromLinkedFileWithGesture();
              if (res) {
                setLinkedFileName(res.fileName);
                setAutoSaveStatus('saved');
                setUnsavedFileChanges(0);
                await loadAll();
                showToast(t.backupLoaded(res.summary.decksCount, res.summary.cardsCount));
                enterApp();
              }
            } catch (err) {
              alert(String(err));
            }
          }}
          onPickBackupFile={async () => {
            try {
              const res = await pickOpenBackupFile();
              if (res) {
                if (res.linkedForAutoSave) {
                  setLinkedFileName(res.fileName);
                  setAutoSaveStatus('saved');
                }
                await loadAll();
                showToast(t.backupLoaded(res.summary.decksCount, res.summary.cardsCount));
                enterApp();
              }
            } catch (err) {
              alert(String(err));
            }
          }}
          onFallbackBackupFile={async (file) => {
            try {
              const summary = await storage.importBackupFile(file);
              await loadAll();
              showToast(t.backupLoaded(summary.decksCount, summary.cardsCount));
              enterApp();
            } catch (err) {
              alert(String(err));
            }
          }}
          onChooseSaveLocation={async () => {
            await handleSaveBackupNow();
            enterApp();
          }}
          onContinue={enterApp}
        />
      ) : activeDeckId !== null ? (
        <Reviewer
          deckId={activeDeckId}
          decks={decks}
          notes={notes}
          noteTypes={noteTypes}
          cards={cards}
          dailyCounts={dailyCounts}
          settings={settings}
          isDark={isDark}
          onBack={() => setActiveDeckId(null)}
          onCardReviewed={handleCardReviewed}
          onUndoReview={handleUndoReview}
          onUpdateCard={handleUpdateCard}
          onOpenDeckOptions={(d) => setOptionsDeck(d)}
          onSaveBackup={handleSaveBackupNow}
          onLessonComplete={handleLessonComplete}
          onFlushAutoSave={handleFlushAutoSave}
          onAddExtraCards={handleAddExtraCards}
          onShowToast={showToast}
        />
      ) : activeTab === 'browser' ? (
        <CardBrowser
          decks={decks}
          notes={notes}
          noteTypes={noteTypes}
          cards={cards}
          initialDeckId={browserDeckId}
          isDark={isDark}
          lang={settings.language}
          onOpenDrawer={() => setDrawerOpen(true)}
          onUpdateCard={handleUpdateCard}
        />
      ) : activeTab === 'stats' ? (
        <StatsView
          cards={cards}
          revlogs={revlogs}
          lang={settings.language}
          onOpenDrawer={() => setDrawerOpen(true)}
        />
      ) : (
        <DeckPicker
          decks={decks}
          cards={cards}
          revlogs={revlogs}
          dailyCounts={dailyCounts}
          lang={settings.language}
          onOpenDrawer={() => setDrawerOpen(true)}
          onSelectDeck={(id) => setActiveDeckId(id)}
          onImportClick={() => fileInputRef.current?.click()}
          onLoadDemo={handleLoadDemo}
          onCreateDeck={handleCreateDeck}
          onAddCard={() => {
            if (decks.length === 0) {
              handleCreateDeck('Default').then(() => setAddCardOpen(true));
            } else {
              setAddCardOpen(true);
            }
          }}
          onOpenDeckOptions={(d) => setOptionsDeck(d)}
          onBrowseDeck={(id) => {
            setBrowserDeckId(id);
            setActiveTab('browser');
          }}
          onResetDeck={async (d) => {
            await storage.resetDeckProgress(d.id);
            await loadAll();
            scheduleAutoSave();
          }}
          onDeleteDeck={async (d) => {
            await storage.deleteDeckCascade(d.id);
            await loadAll();
            scheduleAutoSave();
          }}
          onSaveBackup={handleSaveBackupNow}
          unsavedFileChanges={unsavedFileChanges}
          linkedFileName={linkedFileName}
          autoSaveStatus={autoSaveStatus}
          onReconnectFile={handleReconnectFile}
          onSyncDump={handleSyncDump}
          onOpenExtraStudy={(d) => {
            setExtraDeckCountInput('10');
            setExtraStudyDeck(d);
          }}
        />
      )}

      <NavDrawer
        open={drawerOpen}
        activeTab={activeTab}
        isDark={isDark}
        lang={settings.language}
        onClose={() => setDrawerOpen(false)}
        onNavigate={(tab) => {
          setBrowserDeckId(null);
          setActiveTab(tab);
        }}
        onImport={() => fileInputRef.current?.click()}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleDark={() =>
          handleUpdateSettings({
            ...settings,
            theme: isDark ? 'light' : 'dark',
          })
        }
      />

      {optionsDeck && (
        <DeckOptionsModal
          deck={optionsDeck}
          lang={settings.language}
          onClose={() => setOptionsDeck(null)}
          onSave={handleSaveDeckOptions}
        />
      )}

      {extraStudyDeck && (
        <div className="backdrop" onClick={() => setExtraStudyDeck(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">
              {t.extraStudyTitle}: {extraStudyDeck.name.split('::').pop()}
            </h3>
            {(() => {
              const info = getRemainingAvailableBeyondLimit(
                extraStudyDeck.id,
                decks,
                cards,
                dailyCounts
              );
              const n = Math.max(1, Math.min(500, Number(extraDeckCountInput) || 10));
              return (
                <>
                  <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    {t.extraStudyDesc(info.extraNewAvailable, info.extraReviewAvailable)}
                  </p>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
                    {[5, 10, 20].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`chip ${Number(extraDeckCountInput) === preset ? 'active' : ''}`}
                        onClick={() => setExtraDeckCountInput(String(preset))}
                      >
                        +{preset}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={500}
                      className="input"
                      aria-label={t.extraCardsCountLabel}
                      style={{ width: 90, padding: '6px 10px', textAlign: 'center' }}
                      value={extraDeckCountInput}
                      onChange={(e) => setExtraDeckCountInput(e.target.value)}
                    />
                  </div>
                  <div className="modal-actions">
                    <button className="btn-secondary" onClick={() => setExtraStudyDeck(null)}>
                      {t.cancel}
                    </button>
                    <button
                      className="btn-primary"
                      onClick={async () => {
                        const addRev = Math.min(n, info.extraReviewAvailable);
                        const addNew = Math.min(n - addRev, info.extraNewAvailable);
                        const targetId = extraStudyDeck.id;
                        setExtraStudyDeck(null);
                        if (addNew + addRev > 0) {
                          await handleAddExtraCards(targetId, addNew, addRev);
                        }
                        setActiveDeckId(targetId);
                      }}
                    >
                      {t.startExtraLesson(n)}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {addCardOpen && (
        <AddCardModal
          decks={decks}
          lang={settings.language}
          onClose={() => setAddCardOpen(false)}
          onAdd={handleAddCard}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onUpdate={handleUpdateSettings}
          onClose={() => setSettingsOpen(false)}
          onDataChanged={async () => { await loadAll(); }}
          onLinkedFileChanged={(name) => {
            setLinkedFileName(name);
            if (!name) setAutoSaveStatus('idle');
          }}
          onShowToast={showToast}
        />
      )}

      {importState.active && (
        <div className="backdrop">
          <div className="modal-card">
            <h3 className="modal-title">{t.importing}</h3>
            <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 10 }}>
              {importState.stage === 'unpacking'
                ? t.importStageUnpack
                : importState.stage === 'saving_cards'
                ? t.importStageCards
                : t.importStageMedia}
            </div>
            <div
              style={{
                height: 8,
                borderRadius: 4,
                background: 'var(--border)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${importState.percent}%`,
                  height: '100%',
                  background: 'var(--primary)',
                  transition: 'width 0.2s',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 72,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#323232',
            color: '#fff',
            padding: '10px 16px',
            borderRadius: 8,
            fontSize: 14,
            zIndex: 80,
            boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
            maxWidth: '90vw',
            textAlign: 'center',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
