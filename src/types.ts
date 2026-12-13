export type CardState = 0 | 1 | 2 | 3; // 0=new, 1=learning, 2=review, 3=relearning
export type CardQueue = -2 | -1 | 0 | 1 | 2; // -2=buried, -1=suspended, 0=new, 1=learning, 2=review
export type Rating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy
export type SchedulerType = 'fsrs' | 'sm2';

export interface FsrsCardData {
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  lastReviewMs?: number;
}

export interface DeckOptions {
  newPerDay: number;
  reviewsPerDay: number;
  learningSteps: number[]; // minutes
  relearningSteps: number[]; // minutes
  graduatingInterval: number; // days
  easyInterval: number; // days
  startingEase: number; // permille (2500 = 250%)
  easyBonus: number; // 1.3
  hardMultiplier: number; // 1.2
  intervalModifier: number; // 1.0
  lapseNewInterval: number; // 0.0
  minLapseInterval: number; // 1 day
  learnAheadMinutes: number; // 20
  scheduler?: SchedulerType;
  fsrsRetention?: number; // 0.70 .. 0.97
  fsrsMaxInterval?: number; // days
}

export const DEFAULT_DECK_OPTIONS: DeckOptions = {
  newPerDay: 20,
  reviewsPerDay: 200,
  learningSteps: [1, 10],
  relearningSteps: [10],
  graduatingInterval: 1,
  easyInterval: 4,
  startingEase: 2500,
  easyBonus: 1.3,
  hardMultiplier: 1.2,
  intervalModifier: 1.0,
  lapseNewInterval: 0,
  minLapseInterval: 1,
  learnAheadMinutes: 20,
  scheduler: 'fsrs',
  fsrsRetention: 0.9,
  fsrsMaxInterval: 36500,
};

export interface Deck {
  id: number;
  name: string; // "::" separated hierarchy
  options: DeckOptions;
  createdAt: number;
}

export interface CardTemplate {
  name: string;
  ord: number;
  qfmt: string;
  afmt: string;
}

export interface NoteType {
  id: number;
  name: string;
  isCloze: boolean;
  css: string;
  fields: string[];
  templates: CardTemplate[];
}

export interface Note {
  id: number;
  modelId: number;
  fields: string[];
  tags: string[];
}

export interface Card {
  id: number;
  noteId: number;
  deckId: number;
  ord: number;
  state: CardState;
  queue: CardQueue;
  due: number;
  ivl: number; // days
  factor: number; // ease permille
  reps: number;
  lapses: number;
  stepIndex: number;
  buriedUntilDay?: number;
  marked?: boolean;
  fsrs?: FsrsCardData;
}

export interface ReviewLog {
  id: number;
  cardId: number;
  deckId: number;
  timestamp: number;
  dayNum: number;
  rating: Rating;
  ivl: number;
  lastIvl: number;
  factor: number;
  timeMs: number;
  state: CardState;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  language: 'ru' | 'en';
  autoPlayAudio: boolean;
  showTimer: boolean;
  showRemainingCounts: boolean;
  askBackupOnStart: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  language: 'ru',
  autoPlayAudio: true,
  showTimer: true,
  showRemainingCounts: true,
  askBackupOnStart: true,
};

export interface DailyDeckCounts {
  dayNum: number;
  newStudied: number;
  reviewStudied: number;
  extraNew?: number;
  extraReview?: number;
}

export interface ImportSummary {
  decksAdded: number;
  notesAdded: number;
  cardsAdded: number;
  mediaAdded: number;
  primaryDeckName: string;
}
