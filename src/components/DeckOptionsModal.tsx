import React, { useState } from 'react';
import { Deck, DeckOptions } from '../types';
import { Lang, translations } from '../i18n';

interface DeckOptionsModalProps {
  deck: Deck;
  lang: Lang;
  onClose: () => void;
  onSave: (deckId: number, options: DeckOptions) => Promise<void>;
}

export const DeckOptionsModal: React.FC<DeckOptionsModalProps> = ({
  deck,
  lang,
  onClose,
  onSave,
}) => {
  const t = translations[lang];
  const [newPerDay, setNewPerDay] = useState(String(deck.options.newPerDay));
  const [reviewsPerDay, setReviewsPerDay] = useState(String(deck.options.reviewsPerDay));
  const [learningSteps, setLearningSteps] = useState(deck.options.learningSteps.join(', '));
  const [relearningSteps, setRelearningSteps] = useState(
    deck.options.relearningSteps.join(', ')
  );
  const [graduatingIvl, setGraduatingIvl] = useState(
    String(deck.options.graduatingInterval)
  );
  const [easyIvl, setEasyIvl] = useState(String(deck.options.easyInterval));

  const parseSteps = (str: string, fallback: number[]) => {
    const nums = str
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    return nums.length > 0 ? nums : fallback;
  };

  const handleSave = async () => {
    await onSave(deck.id, {
      ...deck.options,
      newPerDay: Math.max(0, Number(newPerDay) || 20),
      reviewsPerDay: Math.max(0, Number(reviewsPerDay) || 200),
      learningSteps: parseSteps(learningSteps, [1, 10]),
      relearningSteps: parseSteps(relearningSteps, [10]),
      graduatingInterval: Math.max(1, Number(graduatingIvl) || 1),
      easyInterval: Math.max(1, Number(easyIvl) || 4),
    });
    onClose();
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">
          {t.deckOptions}: {deck.name.split('::').pop()}
        </h3>

        <div className="field-group">
          <label className="field-label">{t.newPerDay}</label>
          <input
            type="number"
            className="input"
            value={newPerDay}
            onChange={(e) => setNewPerDay(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.reviewsPerDay}</label>
          <input
            type="number"
            className="input"
            value={reviewsPerDay}
            onChange={(e) => setReviewsPerDay(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.learningSteps}</label>
          <input
            className="input"
            value={learningSteps}
            onChange={(e) => setLearningSteps(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.relearningSteps}</label>
          <input
            className="input"
            value={relearningSteps}
            onChange={(e) => setRelearningSteps(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.graduatingIvl}</label>
          <input
            type="number"
            className="input"
            value={graduatingIvl}
            onChange={(e) => setGraduatingIvl(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.easyIvl}</label>
          <input
            type="number"
            className="input"
            value={easyIvl}
            onChange={(e) => setEasyIvl(e.target.value)}
          />
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="btn-primary" onClick={handleSave}>
            {t.save}
          </button>
        </div>
      </div>
    </div>
  );
};
