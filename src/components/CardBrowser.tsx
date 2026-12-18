import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, Menu, RotateCcw, Search, Star, X } from 'lucide-react';
import { Card, Deck, Note, NoteType } from '../types';
import { getAnkiDayNumber, getSubdeckIds } from '../core/scheduler';
import { renderCardContent, resolveMediaUrlsInHtml } from '../core/templateRenderer';
import { storage } from '../db/storage';
import { Lang, translations } from '../i18n';
import { CardFrame } from './CardFrame';

interface CardBrowserProps {
  decks: Deck[];
  notes: Note[];
  noteTypes: NoteType[];
  cards: Card[];
  initialDeckId: number | null;
  isDark: boolean;
  lang: Lang;
  onOpenDrawer: () => void;
  onUpdateCard: (card: Card) => Promise<void>;
}

type FilterMode = 'all' | 'due' | 'new' | 'suspended' | 'marked';

export const CardBrowser: React.FC<CardBrowserProps> = ({
  decks,
  notes,
  noteTypes,
  cards,
  initialDeckId,
  isDark,
  lang,
  onOpenDrawer,
  onUpdateCard,
}) => {
  const t = translations[lang];
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [deckFilter, setDeckFilter] = useState<number | 'all'>(initialDeckId ?? 'all');
  const [previewCard, setPreviewCard] = useState<Card | null>(null);
  const [resolvedPreviewHtml, setResolvedPreviewHtml] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(100);
  const [confirmExcludeCard, setConfirmExcludeCard] = useState<Card | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewBlobUrlsRef = useRef<string[]>([]);

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopPreviewAudio();
      previewBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      previewBlobUrlsRef.current = [];
    };
  }, []);

  const playPreviewSound = async (filename: string) => {
    try {
      const blob = await storage.getMediaBlob(filename);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      if (previewAudioRef.current) previewAudioRef.current.pause();
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play().catch(() => {});
    } catch {
      // ignore
    }
  };

  const noteMap = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const ntMap = useMemo(() => new Map(noteTypes.map((nt) => [nt.id, nt])), [noteTypes]);
  const deckMap = useMemo(() => new Map(decks.map((d) => [d.id, d])), [decks]);

  const allFilteredCards = useMemo(() => {
    const today = getAnkiDayNumber();
    const q = query.trim().toLowerCase();
    const subIds =
      deckFilter === 'all' ? null : getSubdeckIds(deckFilter, decks);

    return cards.filter((c) => {
      if (subIds && !subIds.has(c.deckId)) return false;
      if (filter === 'new' && c.queue !== 0) return false;
      if (filter === 'suspended' && c.queue !== -1) return false;
      if (filter === 'marked' && !c.marked) return false;
      if (filter === 'due') {
        const isDue = c.queue === 1 || (c.queue === 2 && c.due <= today);
        if (!isDue) return false;
      }
      if (q) {
        const note = noteMap.get(c.noteId);
        const text = (note?.fields.join(' ') ?? '').replace(/<[^>]*>/g, '').toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [cards, decks, deckFilter, filter, query, noteMap]);

  const filteredCards = useMemo(
    () => allFilteredCards.slice(0, visibleLimit),
    [allFilteredCards, visibleLimit]
  );

  const strip = (s: string) =>
    s.replace(/\[sound:[^\]]+\]/g, '🔊').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  const previewRendered = useMemo(() => {
    if (!previewCard) return null;
    const note = noteMap.get(previewCard.noteId);
    const nt = note ? ntMap.get(note.modelId) : undefined;
    const deck = deckMap.get(previewCard.deckId);
    if (!note || !nt) return null;
    return renderCardContent(previewCard, note, nt, deck?.name ?? '');
  }, [previewCard, noteMap, ntMap, deckMap]);

  useEffect(() => {
    stopPreviewAudio();
    previewBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    previewBlobUrlsRef.current = [];
    if (!previewRendered) {
      setResolvedPreviewHtml('');
      return;
    }
    let cancelled = false;
    resolveMediaUrlsInHtml(
      previewRendered.backHtml,
      storage.getMediaBlob,
      previewBlobUrlsRef.current
    ).then((html) => {
      if (!cancelled) setResolvedPreviewHtml(html);
    });
    return () => {
      cancelled = true;
    };
  }, [previewCard?.id, previewRendered]);

  return (
    <>
      <header className="appbar">
        <button className="icon-btn" onClick={onOpenDrawer} aria-label="Menu">
          <Menu size={22} />
        </button>
        <div className="appbar-title">{t.cardBrowser}</div>
      </header>

      <div style={{ padding: '8px 12px', background: 'var(--surface)', display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, opacity: 0.5 }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          className="select"
          style={{ width: 'auto', maxWidth: 140 }}
          value={deckFilter}
          onChange={(e) =>
            setDeckFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
          }
        >
          <option value="all">{t.filterAll}</option>
          {decks.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div className="chip-row" style={{ alignItems: 'center' }}>
        {(['all', 'due', 'new', 'suspended', 'marked'] as FilterMode[]).map((m) => (
          <button
            key={m}
            className={`chip ${filter === m ? 'active' : ''}`}
            onClick={() => {
              setFilter(m);
              setVisibleLimit(100);
            }}
          >
            {m === 'all'
              ? t.filterAll
              : m === 'due'
              ? t.filterDue
              : m === 'new'
              ? t.filterNew
              : m === 'suspended'
              ? t.filterSuspended
              : t.filterMarked}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          {t.showingCardsCount(filteredCards.length, allFilteredCards.length)}
        </span>
      </div>

      <div className="deck-list-scroll" style={{ paddingBottom: 20 }}>
        {filteredCards.length === 0 ? (
          <div className="empty-state">
            <div style={{ color: 'var(--text-secondary)' }}>{t.noCardsFound}</div>
          </div>
        ) : (
          filteredCards.map((c) => {
            const note = noteMap.get(c.noteId);
            const f0 = strip(note?.fields[0] ?? '');
            const f1 = strip(note?.fields[1] ?? '');
            return (
              <div
                key={c.id}
                className="deck-row"
                style={{ opacity: c.queue === -1 ? 0.5 : 1 }}
                onClick={() => setPreviewCard(c)}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f0 || '(empty)'}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f1}
                  </div>
                </div>
                {c.marked && <Star size={16} fill="#fbc02d" color="#fbc02d" />}
                <button
                  className="icon-btn"
                  style={{ width: 34, height: 34, color: 'var(--text-secondary)' }}
                  title={c.queue === -1 ? t.unsuspendCard : t.excludeCard}
                  aria-label={c.queue === -1 ? t.unsuspendCard : t.excludeCard}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (c.queue === -1) {
                      await onUpdateCard({
                        ...c,
                        queue: c.state === 0 ? 0 : c.state === 2 ? 2 : 1,
                      });
                    } else {
                      setConfirmExcludeCard(c);
                    }
                  }}
                >
                  {c.queue === -1 ? <RotateCcw size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            );
          })
        )}
        {filteredCards.length < allFilteredCards.length && (
          <div style={{ padding: 14, textAlign: 'center' }}>
            <button
              className="btn-secondary"
              onClick={() => setVisibleLimit((v) => v + 100)}
            >
              {t.loadMore}
            </button>
          </div>
        )}
      </div>

      {previewCard && previewRendered && (
        <div className="backdrop" onClick={() => setPreviewCard(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 600 }}>
                {deckMap.get(previewCard.deckId)?.name ?? ''}
              </span>
              <button className="icon-btn" style={{ color: 'var(--text)' }} onClick={() => setPreviewCard(null)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: 10, background: 'var(--bg)', borderRadius: 8, maxHeight: '50dvh', overflowY: 'auto' }}>
              <CardFrame
                html={resolvedPreviewHtml || previewRendered.backHtml}
                css={previewRendered.css}
                isDark={isDark}
                onPlaySound={playPreviewSound}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn-secondary"
                onClick={async () => {
                  if (previewCard.queue === -1) {
                    const updated: Card = {
                      ...previewCard,
                      queue: previewCard.state === 0 ? 0 : previewCard.state === 2 ? 2 : 1,
                    };
                    await onUpdateCard(updated);
                    setPreviewCard(updated);
                  } else {
                    setConfirmExcludeCard(previewCard);
                  }
                }}
              >
                {previewCard.queue === -1 ? t.unsuspendCard : t.suspendCard}
              </button>
              <button className="btn-primary" onClick={() => setPreviewCard(null)}>
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmExcludeCard && (
        <div className="backdrop" onClick={() => setConfirmExcludeCard(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{t.confirmExcludeTitle}</h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {t.confirmExcludeDesc}
            </p>
            <div className="modal-actions">
              <button
                className="btn-secondary"
                onClick={() => setConfirmExcludeCard(null)}
              >
                {t.cancel}
              </button>
              <button
                className="btn-primary"
                style={{ background: 'var(--btn-again)' }}
                onClick={async () => {
                  const updated: Card = { ...confirmExcludeCard, queue: -1 };
                  setConfirmExcludeCard(null);
                  await onUpdateCard(updated);
                  if (previewCard?.id === updated.id) setPreviewCard(updated);
                }}
              >
                {t.excludeConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
