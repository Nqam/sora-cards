import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  EyeOff,
  MoreVertical,
  Save,
  Star,
  Undo2,
  Volume2,
} from 'lucide-react';
import {
  AppSettings,
  Card,
  DailyDeckCounts,
  Deck,
  DEFAULT_DECK_OPTIONS,
  Note,
  NoteType,
  Rating,
  ReviewLog,
} from '../types';
import {
  getAnkiDayNumber,
  getRemainingAvailableBeyondLimit,
  pickAheadPracticeCards,
  pickNextCard,
  previewRatings,
} from '../core/scheduler';
import { renderCardContent, resolveMediaUrlsInHtml } from '../core/templateRenderer';
import { storage } from '../db/storage';
import { translations } from '../i18n';
import { CardFrame } from './CardFrame';

interface ReviewerProps {
  deckId: number;
  decks: Deck[];
  notes: Note[];
  noteTypes: NoteType[];
  cards: Card[];
  dailyCounts: Record<number, DailyDeckCounts>;
  settings: AppSettings;
  isDark: boolean;
  onBack: () => void;
  onCardReviewed: (updatedCard: Card, log: ReviewLog, newCounts: Record<number, DailyDeckCounts>) => Promise<void>;
  onUndoReview: (prevCard: Card, logId: number, prevCounts: Record<number, DailyDeckCounts>) => Promise<void>;
  onUpdateCard: (card: Card) => Promise<void>;
  onOpenDeckOptions: (deck: Deck) => void;
  onSaveBackup?: () => void;
  onLessonComplete?: () => void;
  onFlushAutoSave?: () => void;
  onAddExtraCards: (deckId: number, extraNew: number, extraReview: number) => Promise<void>;
  onShowToast?: (msg: string) => void;
}

interface UndoEntry {
  prevCard: Card;
  logId: number | null;
  prevCounts: Record<number, DailyDeckCounts>;
}

export const Reviewer: React.FC<ReviewerProps> = ({
  deckId,
  decks,
  notes,
  noteTypes,
  cards,
  dailyCounts,
  settings,
  isDark,
  onBack,
  onCardReviewed,
  onUndoReview,
  onUpdateCard,
  onOpenDeckOptions,
  onSaveBackup,
  onLessonComplete,
  onFlushAutoSave,
  onAddExtraCards,
  onShowToast,
}) => {
  const t = translations[settings.language];
  const deck = decks.find((d) => d.id === deckId);
  const [showAnswer, setShowAnswer] = useState(false);
  const [studiedInSession, setStudiedInSession] = useState(0);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cardInfoOpen, setCardInfoOpen] = useState(false);
  const [confirmExcludeOpen, setConfirmExcludeOpen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [resolvedFront, setResolvedFront] = useState('');
  const [resolvedBack, setResolvedBack] = useState('');
  const [turnKey, setTurnKey] = useState(0);
  const [extraCountInput, setExtraCountInput] = useState('10');
  const [practiceQueue, setPracticeQueue] = useState<Card[]>([]);

  const typedAnswerRef = useRef('');
  const viewportRef = useRef<HTMLDivElement>(null);
  const cardStartMsRef = useRef(Date.now());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioSessionRef = useRef(0);
  const blobUrlsRef = useRef<string[]>([]);
  const ratingLockRef = useRef(false);
  const lastLogIdRef = useRef(0);
  const lessonCompletedRef = useRef(false);

  const { card: scheduledCard, counts, nextLearnWaitMs } = useMemo(
    () => pickNextCard(deckId, decks, cards, dailyCounts, Date.now(), 5, studiedInSession),
    [deckId, decks, cards, dailyCounts, studiedInSession]
  );

  const isPracticeMode = !scheduledCard && practiceQueue.length > 0;
  const card = scheduledCard ?? (practiceQueue[0] ?? null);

  const beyondLimit = useMemo(
    () => getRemainingAvailableBeyondLimit(deckId, decks, cards, dailyCounts),
    [deckId, decks, cards, dailyCounts]
  );

  const note = useMemo(
    () => (card ? notes.find((n) => n.id === card.noteId) : undefined),
    [card, notes]
  );
  const noteType = useMemo(
    () => (note ? noteTypes.find((nt) => nt.id === note.modelId) : undefined),
    [note, noteTypes]
  );
  const cardDeck = useMemo(
    () => (card ? decks.find((d) => d.id === card.deckId) ?? deck : deck),
    [card, decks, deck]
  );

  const rendered = useMemo(() => {
    if (!card || !note || !noteType || !cardDeck) return null;
    return renderCardContent(card, note, noteType, cardDeck.name, '');
  }, [card, note, noteType, cardDeck]);

  const playSound = useCallback(async (filename: string): Promise<void> => {
    try {
      const blob = await storage.getMediaBlob(filename);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      await new Promise<void>((resolve) => {
        const done = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      });
    } catch {
      // ignore playback restrictions
    }
  }, []);

  const playSoundQueue = useCallback(
    async (sounds: string[]) => {
      const session = ++audioSessionRef.current;
      for (const s of sounds) {
        if (audioSessionRef.current !== session) break;
        await playSound(s);
      }
    },
    [playSound]
  );

  // Stop audio and revoke blob URLs on unmount
  useEffect(() => {
    return () => {
      audioSessionRef.current++;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
    };
  }, []);

  // Resolve media URLs and reset timer when card or turn changes
  useEffect(() => {
    audioSessionRef.current++;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    blobUrlsRef.current = [];
    setShowAnswer(false);
    typedAnswerRef.current = '';
    if (viewportRef.current) viewportRef.current.scrollTop = 0;
    setElapsedSec(0);
    ratingLockRef.current = false;
    cardStartMsRef.current = Date.now();

    if (!rendered) {
      setResolvedFront('');
      setResolvedBack('');
      return;
    }

    let cancelled = false;
    (async () => {
      const f = await resolveMediaUrlsInHtml(
        rendered.frontHtml,
        storage.getMediaBlob,
        blobUrlsRef.current
      );
      const b = await resolveMediaUrlsInHtml(
        rendered.backHtml,
        storage.getMediaBlob,
        blobUrlsRef.current
      );
      if (!cancelled) {
        setResolvedFront(f);
        setResolvedBack(b);
      }
    })();

    if (settings.autoPlayAudio && rendered.frontSounds.length > 0) {
      playSoundQueue(rendered.frontSounds);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, turnKey]);

  // Trigger automatic dump save when lesson finishes
  useEffect(() => {
    if (!card && studiedInSession > 0 && !lessonCompletedRef.current) {
      lessonCompletedRef.current = true;
      onLessonComplete?.();
    } else if (card) {
      lessonCompletedRef.current = false;
    }
  }, [card, studiedInSession, onLessonComplete]);

  // Update back HTML if typedAnswer changes before flip
  useEffect(() => {
    if (!rendered || !showAnswer) return;
    resolveMediaUrlsInHtml(
      rendered.backHtml,
      storage.getMediaBlob,
      blobUrlsRef.current
    ).then(setResolvedBack);
  }, [rendered, showAnswer]);

  // Card timer
  useEffect(() => {
    if (!card || !settings.showTimer) return;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - cardStartMsRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [card?.id, settings.showTimer]);

  const handleShowAnswer = useCallback(async () => {
    if (card && note && noteType && cardDeck && typedAnswerRef.current) {
      const backWithTyped = renderCardContent(
        card,
        note,
        noteType,
        cardDeck.name,
        typedAnswerRef.current
      );
      const resolved = await resolveMediaUrlsInHtml(
        backWithTyped.backHtml,
        storage.getMediaBlob,
        blobUrlsRef.current
      );
      setResolvedBack(resolved);
    }
    setShowAnswer(true);
    if (settings.autoPlayAudio && rendered && rendered.backSounds.length > 0) {
      playSoundQueue(rendered.backSounds);
    }
  }, [card, note, noteType, cardDeck, settings.autoPlayAudio, rendered, playSoundQueue]);

  const ratings = useMemo(() => {
    if (!card) return null;
    const opts = cardDeck?.options ?? deck?.options ?? DEFAULT_DECK_OPTIONS;
    return previewRatings(card, opts, Date.now(), settings.language);
  }, [card, cardDeck, deck, settings.language]);

  const handleRate = useCallback(
    async (rating: Rating) => {
      if (!card || !ratings || ratingLockRef.current) return;
      ratingLockRef.current = true;
      const nowMs = Date.now();
      const logId = Math.max(nowMs, lastLogIdRef.current + 1);
      lastLogIdRef.current = logId;
      const todayDay = getAnkiDayNumber(nowMs);
      const timeMs = Math.min(60_000, Math.max(200, nowMs - cardStartMsRef.current));
      const nextCard = ratings[rating].nextCard;

      const log: ReviewLog = {
        id: logId,
        cardId: card.id,
        deckId: card.deckId,
        timestamp: nowMs,
        dayNum: todayDay,
        rating,
        ivl: nextCard.ivl,
        lastIvl: card.ivl,
        factor: nextCard.factor,
        timeMs,
        state: card.state,
      };

      if (isPracticeMode) {
        if (rating === 1) {
          setPracticeQueue((q) => [...q.slice(1), q[0]]);
        } else {
          setPracticeQueue((q) => q.slice(1));
        }
        setStudiedInSession((c) => c + 1);
        setTurnKey((k) => k + 1);
        ratingLockRef.current = false;
        return;
      }

      const prevCounts = { ...dailyCounts };
      const newCounts = { ...prevCounts };

      // Increment daily counts for the card's deck and all its ancestor decks
      const targetDeckIds = new Set<number>([deckId, card.deckId]);
      const cardDeckObj = decks.find((d) => d.id === card.deckId);
      if (cardDeckObj) {
        const parts = cardDeckObj.name.split('::');
        for (let i = 1; i < parts.length; i++) {
          const ancName = parts.slice(0, i).join('::');
          const anc = decks.find((d) => d.name === ancName);
          if (anc) targetDeckIds.add(anc.id);
        }
      }

      for (const did of targetDeckIds) {
        const cur =
          newCounts[did] && newCounts[did].dayNum === todayDay
            ? { ...newCounts[did] }
            : { dayNum: todayDay, newStudied: 0, reviewStudied: 0 };
        if (card.state === 0) cur.newStudied += 1;
        else if (card.state === 2) cur.reviewStudied += 1;
        newCounts[did] = cur;
      }

      setUndoStack((s) => [...s.slice(-19), { prevCard: card, logId: log.id, prevCounts }]);
      setStudiedInSession((c) => c + 1);
      setTurnKey((k) => k + 1);
      await onCardReviewed(nextCard, log, newCounts);
      ratingLockRef.current = false;
    },
    [card, ratings, dailyCounts, deckId, decks, isPracticeMode, onCardReviewed]
  );

  const handleSuspendCard = useCallback(async () => {
    if (!card) return;
    const prevCard = card;
    setUndoStack((s) => [...s.slice(-19), { prevCard, logId: null, prevCounts: dailyCounts }]);
    if (isPracticeMode) {
      setPracticeQueue((q) => q.slice(1));
    }
    setTurnKey((k) => k + 1);
    await onUpdateCard({ ...card, queue: -1 });
    onShowToast?.(t.cardExcludedToast);
  }, [card, dailyCounts, isPracticeMode, onUpdateCard, onShowToast, t.cardExcludedToast]);

  const handleUndo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((s) => s.slice(0, -1));
    setTurnKey((k) => k + 1);
    if (last.logId === null) {
      await onUpdateCard(last.prevCard);
    } else {
      await onUndoReview(last.prevCard, last.logId, last.prevCounts);
    }
  }, [undoStack, onUndoReview, onUpdateCard]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (!card) return;
      if (!showAnswer && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        handleShowAnswer();
      } else if (showAnswer) {
        if (e.key === '1') handleRate(1);
        else if (e.key === '2') handleRate(2);
        else if (e.key === '3' || e.code === 'Space') {
          e.preventDefault();
          handleRate(3);
        } else if (e.key === '4') handleRate(4);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, showAnswer, handleShowAnswer, handleRate, handleUndo]);

  const formatSec = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const deckShortName = deck?.name.split('::').pop() ?? t.appName;

  return (
    <>
      <header className="appbar">
        <button
          className="icon-btn"
          onClick={() => {
            onFlushAutoSave?.();
            onBack();
          }}
          aria-label="Back"
        >
          <ArrowLeft size={22} />
        </button>
        <div className="appbar-title">{deckShortName}</div>
        {undoStack.length > 0 && (
          <button className="icon-btn" onClick={handleUndo} aria-label={t.undo}>
            <Undo2 size={20} />
          </button>
        )}
        {rendered && (rendered.frontSounds.length > 0 || rendered.backSounds.length > 0) && (
          <button
            className="icon-btn"
            onClick={() =>
              playSoundQueue(
                showAnswer && rendered.backSounds.length > 0
                  ? rendered.backSounds
                  : rendered.frontSounds
              )
            }
            aria-label={t.replayAudio}
          >
            <Volume2 size={20} />
          </button>
        )}
        {card && (
          <>
            <button
              className="icon-btn"
              onClick={() => setConfirmExcludeOpen(true)}
              aria-label={t.excludeCard}
              title={t.excludeCard}
            >
              <EyeOff size={20} />
            </button>
            <button
              className="icon-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="More"
            >
              <MoreVertical size={20} />
            </button>
          </>
        )}
      </header>

      {settings.showRemainingCounts && (
        <div className="reviewer-status">
          <div className="status-counts">
            <span className={`cnt-new ${card?.state === 0 ? 'status-active' : ''}`}>
              {counts.newCount}
            </span>
            <span
              className={`cnt-learn ${
                card?.state === 1 || card?.state === 3 ? 'status-active' : ''
              }`}
            >
              {counts.learnCount}
            </span>
            <span className={`cnt-review ${card?.state === 2 ? 'status-active' : ''}`}>
              {counts.reviewCount}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isPracticeMode && (
              <span
                style={{
                  fontSize: 11,
                  padding: '2px 8px',
                  borderRadius: 10,
                  background: 'var(--primary)',
                  color: '#fff',
                }}
              >
                {t.extraPracticeBadge}
              </span>
            )}
            {card?.marked && <Star size={16} fill="#fbc02d" color="#fbc02d" />}
            {settings.showTimer && card && (
              <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {formatSec(elapsedSec)}
              </span>
            )}
          </div>
        </div>
      )}

      {menuOpen && card && (
        <div
          className="menu-popover"
          style={{ right: 10, top: 56 }}
          onClick={() => setMenuOpen(false)}
        >
          <button
            className="menu-item"
            onClick={() => onUpdateCard({ ...card, marked: !card.marked })}
          >
            {card.marked ? t.unmarkCard : t.markCard}
          </button>
          <button
            className="menu-item"
            onClick={() =>
              onUpdateCard({
                ...card,
                queue: -2,
                buriedUntilDay: getAnkiDayNumber() + 1,
              })
            }
          >
            {t.buryCard}
          </button>
          <button
            className="menu-item"
            onClick={() => setConfirmExcludeOpen(true)}
          >
            {t.suspendCard}
          </button>
          <button className="menu-item" onClick={() => setCardInfoOpen(true)}>
            {t.cardInfo}
          </button>
          {deck && (
            <button className="menu-item" onClick={() => onOpenDeckOptions(deck)}>
              {t.deckOptions}
            </button>
          )}
        </div>
      )}

      <div ref={viewportRef} className="card-viewport" onClick={() => setMenuOpen(false)}>
        {!card || !rendered ? (
          <div className="empty-state" style={{ marginTop: 32 }}>
            <CheckCircle2 size={56} color="var(--count-review)" />
            <h2 style={{ margin: 0 }}>{t.congratsTitle}</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', maxWidth: 340 }}>
              {t.congratsDesc}
            </p>
            {nextLearnWaitMs !== null && (
              <p style={{ margin: 0, fontSize: 14, color: 'var(--primary)' }}>
                {t.congratsWait(Math.max(1, Math.ceil(nextLearnWaitMs / 60_000)))}
              </p>
            )}
            {beyondLimit.totalCardsInDeck > 0 && (
              <div
                className="stat-card"
                style={{ width: '100%', maxWidth: 360, textAlign: 'left', marginTop: 6 }}
              >
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>
                  {t.extraStudyTitle}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  {t.extraStudyDesc(
                    beyondLimit.extraNewAvailable,
                    beyondLimit.extraReviewAvailable
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                  {[5, 10, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`chip ${Number(extraCountInput) === preset ? 'active' : ''}`}
                      onClick={() => setExtraCountInput(String(preset))}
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
                    style={{ width: 84, padding: '6px 10px', textAlign: 'center' }}
                    value={extraCountInput}
                    onChange={(e) => setExtraCountInput(e.target.value)}
                  />
                </div>
                <button
                  className="btn-primary"
                  style={{ width: '100%' }}
                  onClick={async () => {
                    const n = Math.max(1, Math.min(500, Number(extraCountInput) || 10));
                    if (beyondLimit.extraNewAvailable > 0 || beyondLimit.extraReviewAvailable > 0) {
                      const addRev = Math.min(n, beyondLimit.extraReviewAvailable);
                      const addNew = Math.min(n - addRev, beyondLimit.extraNewAvailable);
                      lessonCompletedRef.current = false;
                      await onAddExtraCards(deckId, addNew, addRev);
                    } else {
                      const ahead = pickAheadPracticeCards(deckId, decks, cards, n);
                      if (ahead.length > 0) {
                        lessonCompletedRef.current = false;
                        setPracticeQueue(ahead);
                        setTurnKey((k) => k + 1);
                      }
                    }
                  }}
                >
                  {t.startExtraLesson(Math.max(1, Math.min(500, Number(extraCountInput) || 10)))}
                </button>
              </div>
            )}
            <button className="btn-primary" onClick={onBack}>
              {t.backToDecks}
            </button>
            {onSaveBackup && (
              <button className="btn-secondary" onClick={onSaveBackup}>
                <Save size={17} /> {t.saveBackupNow}
              </button>
            )}
          </div>
        ) : (
          <CardFrame
            html={showAnswer ? resolvedBack : resolvedFront}
            css={rendered.css}
            isDark={isDark}
            onPlaySound={playSound}
            onTypeChange={(val) => {
              typedAnswerRef.current = val;
            }}
          />
        )}
      </div>

      {card && ratings && (
        <div className="answer-bar">
          {!showAnswer ? (
            <button className="show-answer-btn" onClick={handleShowAnswer}>
              {t.showAnswer}
            </button>
          ) : (
            <div className="rating-grid">
              <button className="rating-btn rating-again" onClick={() => handleRate(1)}>
                <span className="rating-ivl">{ratings[1].label}</span>
                <span className="rating-label">{t.again}</span>
              </button>
              <button className="rating-btn rating-hard" onClick={() => handleRate(2)}>
                <span className="rating-ivl">{ratings[2].label}</span>
                <span className="rating-label">{t.hard}</span>
              </button>
              <button className="rating-btn rating-good" onClick={() => handleRate(3)}>
                <span className="rating-ivl">{ratings[3].label}</span>
                <span className="rating-label">{t.good}</span>
              </button>
              <button className="rating-btn rating-easy" onClick={() => handleRate(4)}>
                <span className="rating-ivl">{ratings[4].label}</span>
                <span className="rating-label">{t.easy}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {confirmExcludeOpen && card && (
        <div className="backdrop" onClick={() => setConfirmExcludeOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{t.confirmExcludeTitle}</h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {t.confirmExcludeDesc}
            </p>
            <div className="modal-actions">
              <button
                className="btn-secondary"
                onClick={() => setConfirmExcludeOpen(false)}
              >
                {t.cancel}
              </button>
              <button
                className="btn-primary"
                style={{ background: 'var(--btn-again)' }}
                onClick={async () => {
                  setConfirmExcludeOpen(false);
                  await handleSuspendCard();
                }}
              >
                {t.excludeConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {cardInfoOpen && card && (
        <div className="backdrop" onClick={() => setCardInfoOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{t.cardInfo}</h3>
            <div style={{ fontSize: 14, lineHeight: 1.7 }}>
              <div>ID: {card.id}</div>
              <div>
                {t.schedulerLabel}:{' '}
                {(cardDeck?.options.scheduler ?? deck?.options.scheduler ?? 'fsrs').toUpperCase()}
              </div>
              <div>Reps: {card.reps}</div>
              <div>Lapses: {card.lapses}</div>
              <div>Interval: {card.ivl} d</div>
              {card.fsrs ? (
                <>
                  <div>
                    {t.fsrsStability}: {card.fsrs.stability.toFixed(1)} d
                  </div>
                  <div>
                    {t.fsrsDifficulty}: {card.fsrs.difficulty.toFixed(1)} / 10
                  </div>
                </>
              ) : (
                <div>Ease: {Math.round(card.factor / 10)}%</div>
              )}
            </div>
            <div className="modal-actions">
              <button className="btn-primary" onClick={() => setCardInfoOpen(false)}>
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
