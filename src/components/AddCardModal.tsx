import React, { useState } from 'react';
import { Deck } from '../types';
import { Lang, translations } from '../i18n';

interface AddCardModalProps {
  decks: Deck[];
  lang: Lang;
  onClose: () => void;
  onAdd: (deckId: number, front: string, back: string) => Promise<void>;
}

export const AddCardModal: React.FC<AddCardModalProps> = ({
  decks,
  lang,
  onClose,
  onAdd,
}) => {
  const t = translations[lang];
  const [deckId, setDeckId] = useState<number>(decks[0]?.id ?? 1);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const handleSubmit = async () => {
    if (!front.trim()) return;
    await onAdd(deckId, front.trim(), back.trim());
    setFront('');
    setBack('');
    onClose();
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">{t.addCard}</h3>
        <div className="field-group">
          <label className="field-label">{t.selectDeck}</label>
          <select
            className="select"
            value={deckId}
            onChange={(e) => setDeckId(Number(e.target.value))}
          >
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field-group">
          <label className="field-label">{t.frontField}</label>
          <textarea
            className="textarea"
            rows={3}
            value={front}
            onChange={(e) => setFront(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t.backField}</label>
          <textarea
            className="textarea"
            rows={3}
            value={back}
            onChange={(e) => setBack(e.target.value)}
          />
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="btn-primary" onClick={handleSubmit}>
            {t.save}
          </button>
        </div>
      </div>
    </div>
  );
};
