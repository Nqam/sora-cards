import { storage } from '../db/storage';
import { Card, Deck, DEFAULT_DECK_OPTIONS, Note, NoteType } from '../types';

export async function loadDemoDeck(): Promise<void> {
  const now = Date.now();
  const deckId = 990001;
  const ntBasicId = 990101;
  const ntClozeId = 990102;

  const deck: Deck = {
    id: deckId,
    name: 'Японский::Базовые фразы (Демо)',
    options: { ...DEFAULT_DECK_OPTIONS },
    createdAt: now,
  };

  const parentDeck: Deck = {
    id: 990000,
    name: 'Японский',
    options: { ...DEFAULT_DECK_OPTIONS },
    createdAt: now,
  };

  const ntBasic: NoteType = {
    id: ntBasicId,
    name: 'Japanese Demo',
    isCloze: false,
    css: `.card {
  font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif;
  font-size: 22px;
  text-align: center;
  line-height: 1.5;
}
.jp { font-size: 32px; font-weight: 600; margin-bottom: 8px; }
.reading { font-size: 16px; opacity: 0.72; margin-bottom: 12px; }
.meaning { font-size: 20px; font-weight: 500; color: #1976D2; }
.nightMode .meaning { color: #64B5F6; }
.example { margin-top: 16px; font-size: 15px; opacity: 0.85; border-top: 1px solid rgba(128,128,128,0.25); padding-top: 12px; }`,
    fields: ['Word', 'Reading', 'Meaning', 'Example'],
    templates: [
      {
        name: 'Recognition',
        ord: 0,
        qfmt: '<div class="jp">{{Word}}</div>',
        afmt: '{{FrontSide}}<hr id="answer"><div class="reading">{{furigana:Reading}}</div><div class="meaning">{{Meaning}}</div>{{#Example}}<div class="example">{{Example}}</div>{{/Example}}',
      },
    ],
  };

  const ntCloze: NoteType = {
    id: ntClozeId,
    name: 'Cloze Demo',
    isCloze: true,
    css: `.card { font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 21px; text-align: center; line-height: 1.5; }
.cloze { font-weight: bold; color: #2196F3; }`,
    fields: ['Text', 'Extra'],
    templates: [
      {
        name: 'Cloze',
        ord: 0,
        qfmt: '{{cloze:Text}}',
        afmt: '{{cloze:Text}}<br><br><small>{{Extra}}</small>',
      },
    ],
  };

  const sampleItems = [
    ['おはようございます', 'お早う[おはよう]ございます', 'Доброе утро (вежливо)', '先生、おはようございます！'],
    ['ありがとうございます', '有難[ありがと]うございます', 'Большое спасибо', '手伝ってくれてありがとうございます。'],
    ['すみません', 'すみません', 'Извините / Простите', 'すみません、駅はどこですか。'],
    ['日本語', '日本語[にほんご]', 'Японский язык', '毎日日本語を勉強しています。'],
    ['電車', '電車[でんしゃ]', 'Электричка / Поезд', '電車で東京へ行きます。'],
  ];

  const notes: Note[] = [];
  const cards: Card[] = [];

  sampleItems.forEach((fields, idx) => {
    const nid = 991000 + idx;
    notes.push({ id: nid, modelId: ntBasicId, fields, tags: ['demo'] });
    cards.push({
      id: 992000 + idx,
      noteId: nid,
      deckId,
      ord: 0,
      state: 0,
      queue: 0,
      due: idx + 1,
      ivl: 0,
      factor: 2500,
      reps: 0,
      lapses: 0,
      stepIndex: 0,
    });
  });

  const clozeNid = 991099;
  notes.push({
    id: clozeNid,
    modelId: ntClozeId,
    fields: ['В японском частица {{c1::は::тема}} маркирует тему предложения.', 'Читается как «ва» (wa), хотя пишется хираганой は (ха).'],
    tags: ['demo', 'grammar'],
  });
  cards.push({
    id: 992099,
    noteId: clozeNid,
    deckId,
    ord: 0,
    state: 0,
    queue: 0,
    due: 6,
    ivl: 0,
    factor: 2500,
    reps: 0,
    lapses: 0,
    stepIndex: 0,
  });

  await storage.putDecks([parentDeck, deck]);
  await storage.putNoteTypes([ntBasic, ntCloze]);
  await storage.putNotes(notes);
  await storage.putCards(cards);
}
