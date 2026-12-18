import {
  Card as FsrsCard,
  createEmptyCard,
  fsrs,
  generatorParameters,
  Grade,
  Rating as FsrsRating,
  State as FsrsState,
  Steps,
} from 'ts-fsrs';
import {
  Card,
  CardQueue,
  CardState,
  DailyDeckCounts,
  Deck,
  DeckOptions,
  DEFAULT_DECK_OPTIONS,
  Rating,
} from '../types';

const DAY_MS = 86_400_000;

/** Anki day number with 4:00 AM local day rollover */
export function getAnkiDayNumber(nowMs = Date.now()): number {
  const tzOffsetMs = new Date(nowMs).getTimezoneOffset() * 60_000;
  return Math.floor((nowMs - tzOffsetMs - 4 * 3_600_000) / DAY_MS);
}

export function normalizeBuriedCard(card: Card, todayDay: number): Card {
  if (card.queue === -2 && card.buriedUntilDay !== undefined && card.buriedUntilDay <= todayDay) {
    const restoredQueue = card.state === 0 ? 0 : card.state === 2 ? 2 : 1;
    return { ...card, queue: restoredQueue, buriedUntilDay: undefined };
  }
  return card;
}

export function formatInterval(
  value: number,
  unit: 'min' | 'day',
  lang: 'ru' | 'en' = 'ru'
): string {
  if (unit === 'min') {
    if (value < 1) return lang === 'ru' ? '<1 мин' : '<1m';
    if (value < 60) return lang === 'ru' ? `${Math.round(value)} мин` : `${Math.round(value)}m`;
    const hrs = Math.round((value / 60) * 10) / 10;
    return lang === 'ru' ? `${hrs} ч` : `${hrs}h`;
  }
  const days = Math.max(1, Math.round(value));
  if (days < 30) return lang === 'ru' ? `${days} дн` : `${days}d`;
  if (days < 365) {
    const mo = Math.round((days / 30) * 10) / 10;
    return lang === 'ru' ? `${mo} мес` : `${mo}mo`;
  }
  const yr = Math.round((days / 365) * 10) / 10;
  return lang === 'ru' ? `${yr} г` : `${yr}y`;
}

export interface RatingPreview {
  rating: Rating;
  nextCard: Card;
  label: string;
}

export function previewRatings(
  rawCard: Card,
  options: DeckOptions = DEFAULT_DECK_OPTIONS,
  nowMs = Date.now(),
  lang: 'ru' | 'en' = 'ru'
): Record<Rating, RatingPreview> {
  if ((options.scheduler ?? 'fsrs') === 'fsrs') {
    return previewRatingsFsrs(rawCard, options, nowMs, lang);
  }
  return previewRatingsSm2(rawCard, options, nowMs, lang);
}

function toFsrsSteps(stepsMin: number[], fallback: Steps): Steps {
  const valid = stepsMin.filter((m) => Number.isFinite(m) && m > 0);
  if (valid.length === 0) return fallback;
  return valid.map((m) => `${Math.round(m)}m` as `${number}m`);
}

function toFsrsCard(card: Card, nowMs: number): FsrsCard {
  const nowDate = new Date(nowMs);
  if (card.state === 0 && !card.fsrs) {
    return createEmptyCard(nowDate);
  }
  if (card.fsrs) {
    const safeLastReviewMs =
      card.fsrs.lastReviewMs !== undefined
        ? Math.min(card.fsrs.lastReviewMs, nowMs)
        : undefined;
    const dueMs =
      card.queue === 1
        ? card.due
        : safeLastReviewMs !== undefined
        ? safeLastReviewMs + Math.max(1, card.ivl) * DAY_MS
        : nowMs;
    return {
      due: new Date(dueMs),
      stability: Math.max(0.1, card.fsrs.stability),
      difficulty: Math.min(10, Math.max(1, card.fsrs.difficulty)),
      scheduled_days: Math.max(0, card.fsrs.scheduledDays),
      learning_steps: Math.max(0, card.fsrs.learningSteps),
      reps: card.reps,
      lapses: card.lapses,
      state: card.state as unknown as FsrsState,
      last_review: safeLastReviewMs !== undefined ? new Date(safeLastReviewMs) : undefined,
    };
  }

  // Seamless migration from SM-2 card without prior FSRS metadata
  const estStability = Math.max(0.1, card.ivl || 1);
  const estDifficulty = Math.min(
    10,
    Math.max(1, 10 - (((card.factor || 2500) - 1300) / 1200) * 5)
  );
  const lastReviewMs = nowMs - Math.max(1, card.ivl || 1) * DAY_MS;
  return {
    due: card.queue === 1 ? new Date(card.due) : nowDate,
    stability: estStability,
    difficulty: estDifficulty,
    scheduled_days: Math.max(0, card.ivl),
    learning_steps: Math.max(0, card.stepIndex),
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as unknown as FsrsState,
    last_review: new Date(lastReviewMs),
  };
}

export function previewRatingsFsrs(
  rawCard: Card,
  options: DeckOptions = DEFAULT_DECK_OPTIONS,
  nowMs = Date.now(),
  lang: 'ru' | 'en' = 'ru'
): Record<Rating, RatingPreview> {
  const todayDay = getAnkiDayNumber(nowMs);
  const card = normalizeBuriedCard(rawCard, todayDay);

  const params = generatorParameters({
    request_retention: Math.min(0.97, Math.max(0.7, options.fsrsRetention ?? 0.9)),
    maximum_interval: Math.max(1, options.fsrsMaxInterval ?? 36500),
    enable_fuzz: false,
    enable_short_term: true,
    learning_steps: toFsrsSteps(options.learningSteps, ['1m', '10m']),
    relearning_steps: toFsrsSteps(options.relearningSteps, ['10m']),
  });

  const engine = fsrs(params);
  const fsrsInput = toFsrsCard(card, nowMs);
  const res = engine.repeat(fsrsInput, new Date(nowMs));

  const mapRating = (rating: Rating): RatingPreview => {
    const item = res[rating as unknown as Grade];
    const fCard = item.card;
    const nextState = Number(fCard.state) as CardState;
    const isShortTerm = nextState === 1 || nextState === 3;
    const diffMs = Math.max(0, fCard.due.getTime() - nowMs);
    const diffDays = Math.max(1, Math.round(fCard.scheduled_days || diffMs / DAY_MS));

    const nextQueue: CardQueue = isShortTerm ? 1 : 2;
    const nextDue = isShortTerm ? fCard.due.getTime() : todayDay + diffDays;
    const nextIvl = isShortTerm ? Math.max(0, card.ivl) : diffDays;

    const nextCard: Card = {
      ...card,
      state: nextState,
      queue: nextQueue,
      due: nextDue,
      ivl: nextIvl,
      stepIndex: fCard.learning_steps,
      reps: fCard.reps,
      lapses: fCard.lapses,
      fsrs: {
        stability: fCard.stability,
        difficulty: fCard.difficulty,
        scheduledDays: fCard.scheduled_days,
        learningSteps: fCard.learning_steps,
        lastReviewMs: fCard.last_review ? fCard.last_review.getTime() : nowMs,
      },
    };

    const label = isShortTerm
      ? formatInterval(Math.max(1, Math.round(diffMs / 60_000)), 'min', lang)
      : formatInterval(diffDays, 'day', lang);

    return { rating, nextCard, label };
  };

  // Ensure ts-fsrs Rating enum matches 1..4
  void FsrsRating.Again;
  return {
    1: mapRating(1),
    2: mapRating(2),
    3: mapRating(3),
    4: mapRating(4),
  };
}

export function previewRatingsSm2(
  rawCard: Card,
  options: DeckOptions = DEFAULT_DECK_OPTIONS,
  nowMs = Date.now(),
  lang: 'ru' | 'en' = 'ru'
): Record<Rating, RatingPreview> {
  const todayDay = getAnkiDayNumber(nowMs);
  const card = normalizeBuriedCard(rawCard, todayDay);

  const makeResult = (rating: Rating, nextCard: Card, value: number, unit: 'min' | 'day'): RatingPreview => ({
    rating,
    nextCard,
    label: formatInterval(value, unit, lang),
  });

  // New (0) or Learning (1)
  if (card.state === 0 || card.state === 1) {
    const steps = options.learningSteps.length > 0 ? options.learningSteps : [1, 10];
    const stepIdx = Math.min(Math.max(0, card.stepIndex), steps.length - 1);

    // Again (1)
    const againMin = steps[0];
    const againCard: Card = {
      ...card,
      state: 1,
      queue: 1,
      stepIndex: 0,
      due: nowMs + againMin * 60_000,
      reps: card.reps + 1,
      factor: card.state === 0 ? options.startingEase : card.factor,
    };

    // Hard (2)
    let hardMin: number;
    if (stepIdx === 0 && steps.length >= 2) {
      hardMin = Math.round((steps[0] + steps[1]) / 2);
    } else if (steps.length === 1) {
      hardMin = Math.round(steps[0] * 1.5);
    } else {
      hardMin = steps[stepIdx];
    }
    const hardCard: Card = {
      ...card,
      state: 1,
      queue: 1,
      stepIndex: stepIdx,
      due: nowMs + hardMin * 60_000,
      reps: card.reps + 1,
      factor: card.state === 0 ? options.startingEase : card.factor,
    };

    // Good (3)
    let goodCard: Card;
    let goodVal: number;
    let goodUnit: 'min' | 'day';
    if (stepIdx + 1 < steps.length) {
      const nextStep = stepIdx + 1;
      goodVal = steps[nextStep];
      goodUnit = 'min';
      goodCard = {
        ...card,
        state: 1,
        queue: 1,
        stepIndex: nextStep,
        due: nowMs + goodVal * 60_000,
        reps: card.reps + 1,
        factor: card.state === 0 ? options.startingEase : card.factor,
      };
    } else {
      goodVal = Math.max(1, options.graduatingInterval);
      goodUnit = 'day';
      goodCard = {
        ...card,
        state: 2,
        queue: 2,
        stepIndex: 0,
        ivl: goodVal,
        due: todayDay + goodVal,
        reps: card.reps + 1,
        factor: options.startingEase,
      };
    }

    // Easy (4)
    const easyVal = Math.max(goodUnit === 'day' ? goodVal + 1 : 1, options.easyInterval);
    const easyCard: Card = {
      ...card,
      state: 2,
      queue: 2,
      stepIndex: 0,
      ivl: easyVal,
      due: todayDay + easyVal,
      reps: card.reps + 1,
      factor: options.startingEase,
    };

    return {
      1: makeResult(1, againCard, againMin, 'min'),
      2: makeResult(2, hardCard, hardMin, 'min'),
      3: makeResult(3, goodCard, goodVal, goodUnit),
      4: makeResult(4, easyCard, easyVal, 'day'),
    };
  }

  // Relearning (3)
  if (card.state === 3) {
    const steps = options.relearningSteps.length > 0 ? options.relearningSteps : [10];
    const stepIdx = Math.min(Math.max(0, card.stepIndex), steps.length - 1);

    const againMin = steps[0];
    const againCard: Card = {
      ...card,
      state: 3,
      queue: 1,
      stepIndex: 0,
      due: nowMs + againMin * 60_000,
      reps: card.reps + 1,
    };

    const hardMin =
      steps.length === 1 ? Math.round(steps[0] * 1.5) : steps[stepIdx];
    const hardCard: Card = {
      ...card,
      state: 3,
      queue: 1,
      stepIndex: stepIdx,
      due: nowMs + hardMin * 60_000,
      reps: card.reps + 1,
    };

    let goodCard: Card;
    let goodVal: number;
    let goodUnit: 'min' | 'day';
    if (stepIdx + 1 < steps.length) {
      const nextStep = stepIdx + 1;
      goodVal = steps[nextStep];
      goodUnit = 'min';
      goodCard = {
        ...card,
        state: 3,
        queue: 1,
        stepIndex: nextStep,
        due: nowMs + goodVal * 60_000,
        reps: card.reps + 1,
      };
    } else {
      goodVal = Math.max(1, card.ivl);
      goodUnit = 'day';
      goodCard = {
        ...card,
        state: 2,
        queue: 2,
        stepIndex: 0,
        ivl: goodVal,
        due: todayDay + goodVal,
        reps: card.reps + 1,
      };
    }

    const easyVal = Math.max(1, card.ivl) + 1;
    const easyCard: Card = {
      ...card,
      state: 2,
      queue: 2,
      stepIndex: 0,
      ivl: easyVal,
      due: todayDay + easyVal,
      reps: card.reps + 1,
    };

    return {
      1: makeResult(1, againCard, againMin, 'min'),
      2: makeResult(2, hardCard, hardMin, 'min'),
      3: makeResult(3, goodCard, goodVal, goodUnit),
      4: makeResult(4, easyCard, easyVal, 'day'),
    };
  }

  // Review (2)
  const ivl = Math.max(1, card.ivl);
  const factor = Math.max(1300, card.factor || options.startingEase);
  const daysLate = Math.max(0, todayDay - card.due);

  // Again (Lapse)
  const lapseIvl = Math.max(
    options.minLapseInterval,
    Math.round(ivl * options.lapseNewInterval)
  );
  const lapseFactor = Math.max(1300, factor - 200);
  const hasRelearn = options.relearningSteps.length > 0;
  const againVal = hasRelearn ? options.relearningSteps[0] : lapseIvl;
  const againUnit: 'min' | 'day' = hasRelearn ? 'min' : 'day';
  const againCard: Card = hasRelearn
    ? {
        ...card,
        state: 3,
        queue: 1,
        stepIndex: 0,
        ivl: lapseIvl,
        factor: lapseFactor,
        due: nowMs + againVal * 60_000,
        reps: card.reps + 1,
        lapses: card.lapses + 1,
      }
    : {
        ...card,
        state: 2,
        queue: 2,
        stepIndex: 0,
        ivl: lapseIvl,
        factor: lapseFactor,
        due: todayDay + lapseIvl,
        reps: card.reps + 1,
        lapses: card.lapses + 1,
      };

  // Hard
  const hardIvl = Math.max(
    ivl === 1 ? 1 : ivl + 1,
    Math.round(ivl * options.hardMultiplier * options.intervalModifier)
  );
  const hardCard: Card = {
    ...card,
    state: 2,
    queue: 2,
    ivl: hardIvl,
    factor: Math.max(1300, factor - 150),
    due: todayDay + hardIvl,
    reps: card.reps + 1,
  };

  // Good
  const goodIvl = Math.max(
    hardIvl + 1,
    Math.round((ivl + daysLate / 2) * (factor / 1000) * options.intervalModifier)
  );
  const goodCard: Card = {
    ...card,
    state: 2,
    queue: 2,
    ivl: goodIvl,
    factor,
    due: todayDay + goodIvl,
    reps: card.reps + 1,
  };

  // Easy
  const easyIvl = Math.max(
    goodIvl + 1,
    Math.round((ivl + daysLate) * (factor / 1000) * options.easyBonus * options.intervalModifier)
  );
  const easyCard: Card = {
    ...card,
    state: 2,
    queue: 2,
    ivl: easyIvl,
    factor: factor + 150,
    due: todayDay + easyIvl,
    reps: card.reps + 1,
  };

  return {
    1: makeResult(1, againCard, againVal, againUnit),
    2: makeResult(2, hardCard, hardIvl, 'day'),
    3: makeResult(3, goodCard, goodIvl, 'day'),
    4: makeResult(4, easyCard, easyIvl, 'day'),
  };
}

export interface DeckDueCounts {
  newCount: number;
  learnCount: number;
  reviewCount: number;
}

export function getSubdeckIds(rootDeckId: number, decks: Deck[]): Set<number> {
  const root = decks.find((d) => d.id === rootDeckId);
  if (!root) return new Set([rootDeckId]);
  const prefix = root.name + '::';
  return new Set(
    decks
      .filter((d) => d.id === rootDeckId || d.name.startsWith(prefix))
      .map((d) => d.id)
  );
}

export function computeDeckDueCounts(
  rootDeckId: number,
  decks: Deck[],
  cards: Card[],
  dailyCounts: Record<number, DailyDeckCounts>,
  nowMs = Date.now()
): DeckDueCounts {
  const todayDay = getAnkiDayNumber(nowMs);
  const deckMap = new Map(decks.map((d) => [d.id, d]));
  const rootDeck = deckMap.get(rootDeckId);
  const subIds = getSubdeckIds(rootDeckId, decks);

  let rawNew = 0;
  let learnCount = 0;
  let rawReview = 0;

  for (const raw of cards) {
    if (!subIds.has(raw.deckId)) continue;
    const c = normalizeBuriedCard(raw, todayDay);
    if (c.queue === -1 || c.queue === -2) continue;
    if (c.queue === 0) {
      rawNew++;
    } else if (c.queue === 1) {
      const opts = deckMap.get(c.deckId)?.options ?? DEFAULT_DECK_OPTIONS;
      if (c.due <= nowMs + opts.learnAheadMinutes * 60_000) {
        learnCount++;
      }
    } else if (c.queue === 2 && c.due <= todayDay) {
      rawReview++;
    }
  }

  const rootOpts = rootDeck?.options ?? DEFAULT_DECK_OPTIONS;
  const todayStat = dailyCounts[rootDeckId];
  const isToday = Boolean(todayStat && todayStat.dayNum === todayDay);
  const newUsed = isToday ? todayStat.newStudied : 0;
  const revUsed = isToday ? todayStat.reviewStudied : 0;
  const extraNew = isToday ? (todayStat.extraNew ?? 0) : 0;
  const extraRev = isToday ? (todayStat.extraReview ?? 0) : 0;

  return {
    newCount: Math.min(rawNew, Math.max(0, rootOpts.newPerDay + extraNew - newUsed)),
    learnCount,
    reviewCount: Math.min(rawReview, Math.max(0, rootOpts.reviewsPerDay + extraRev - revUsed)),
  };
}

/** Single-pass O(C + D) due-count computation for all decks in DeckPicker */
export function computeAllDeckDueCounts(
  decks: Deck[],
  cards: Card[],
  dailyCounts: Record<number, DailyDeckCounts>,
  nowMs = Date.now()
): Map<number, DeckDueCounts> {
  const todayDay = getAnkiDayNumber(nowMs);
  const deckById = new Map(decks.map((d) => [d.id, d]));
  const deckByName = new Map(decks.map((d) => [d.name, d]));
  const rawPerDeck = new Map<number, { n: number; l: number; r: number }>();

  for (const d of decks) {
    rawPerDeck.set(d.id, { n: 0, l: 0, r: 0 });
  }

  for (const raw of cards) {
    const c = normalizeBuriedCard(raw, todayDay);
    if (c.queue === -1 || c.queue === -2) continue;
    const deck = deckById.get(c.deckId);
    if (!deck) continue;
    const bucket = rawPerDeck.get(c.deckId)!;
    if (c.queue === 0) {
      bucket.n++;
    } else if (c.queue === 1) {
      const opts = deck.options ?? DEFAULT_DECK_OPTIONS;
      if (c.due <= nowMs + opts.learnAheadMinutes * 60_000) {
        bucket.l++;
      }
    } else if (c.queue === 2 && c.due <= todayDay) {
      bucket.r++;
    }
  }

  // Roll up child deck raw counts into ancestor decks
  const rolledRaw = new Map<number, { n: number; l: number; r: number }>();
  for (const d of decks) {
    rolledRaw.set(d.id, { ...rawPerDeck.get(d.id)! });
  }
  for (const d of decks) {
    const own = rawPerDeck.get(d.id)!;
    if (own.n === 0 && own.l === 0 && own.r === 0) continue;
    const parts = d.name.split('::');
    for (let i = 1; i < parts.length; i++) {
      const anc = deckByName.get(parts.slice(0, i).join('::'));
      if (anc) {
        const ab = rolledRaw.get(anc.id)!;
        ab.n += own.n;
        ab.l += own.l;
        ab.r += own.r;
      }
    }
  }

  const result = new Map<number, DeckDueCounts>();
  for (const d of decks) {
    const raw = rolledRaw.get(d.id)!;
    const opts = d.options ?? DEFAULT_DECK_OPTIONS;
    const todayStat = dailyCounts[d.id];
    const isToday = Boolean(todayStat && todayStat.dayNum === todayDay);
    const newUsed = isToday ? todayStat.newStudied : 0;
    const revUsed = isToday ? todayStat.reviewStudied : 0;
    const extraNew = isToday ? (todayStat.extraNew ?? 0) : 0;
    const extraRev = isToday ? (todayStat.extraReview ?? 0) : 0;

    result.set(d.id, {
      newCount: Math.min(raw.n, Math.max(0, opts.newPerDay + extraNew - newUsed)),
      learnCount: raw.l,
      reviewCount: Math.min(raw.r, Math.max(0, opts.reviewsPerDay + extraRev - revUsed)),
    });
  }
  return result;
}

export function getRemainingAvailableBeyondLimit(
  rootDeckId: number,
  decks: Deck[],
  cards: Card[],
  dailyCounts: Record<number, DailyDeckCounts>,
  nowMs = Date.now()
): { extraNewAvailable: number; extraReviewAvailable: number; totalCardsInDeck: number } {
  const todayDay = getAnkiDayNumber(nowMs);
  const subIds = getSubdeckIds(rootDeckId, decks);
  const shown = computeDeckDueCounts(rootDeckId, decks, cards, dailyCounts, nowMs);

  let rawNew = 0;
  let rawReview = 0;
  let totalCardsInDeck = 0;

  for (const raw of cards) {
    if (!subIds.has(raw.deckId)) continue;
    const c = normalizeBuriedCard(raw, todayDay);
    if (c.queue === -1 || c.queue === -2) continue;
    totalCardsInDeck++;
    if (c.queue === 0) rawNew++;
    else if (c.queue === 2 && c.due <= todayDay) rawReview++;
  }

  return {
    extraNewAvailable: Math.max(0, rawNew - shown.newCount),
    extraReviewAvailable: Math.max(0, rawReview - shown.reviewCount),
    totalCardsInDeck,
  };
}

export function pickAheadPracticeCards(
  rootDeckId: number,
  decks: Deck[],
  cards: Card[],
  count: number,
  nowMs = Date.now()
): Card[] {
  const todayDay = getAnkiDayNumber(nowMs);
  const subIds = getSubdeckIds(rootDeckId, decks);
  const pool: Card[] = [];

  for (const raw of cards) {
    if (!subIds.has(raw.deckId)) continue;
    const c = normalizeBuriedCard(raw, todayDay);
    if (c.queue === -1 || c.queue === -2) continue;
    pool.push(c);
  }

  pool.sort((a, b) => {
    if (a.state !== b.state) return a.state - b.state;
    if (a.due !== b.due) return a.due - b.due;
    return a.ivl - b.ivl;
  });

  return pool.slice(0, Math.max(1, count));
}

export function pickNextCard(
  rootDeckId: number,
  decks: Deck[],
  cards: Card[],
  dailyCounts: Record<number, DailyDeckCounts>,
  nowMs = Date.now(),
  preferNewEvery = 5,
  studiedInSession = 0
): { card: Card | null; counts: DeckDueCounts; nextLearnWaitMs: number | null } {
  const todayDay = getAnkiDayNumber(nowMs);
  const deckMap = new Map(decks.map((d) => [d.id, d]));
  const rootDeck = deckMap.get(rootDeckId);
  const rootOpts = rootDeck?.options ?? DEFAULT_DECK_OPTIONS;
  const subIds = getSubdeckIds(rootDeckId, decks);
  const counts = computeDeckDueCounts(rootDeckId, decks, cards, dailyCounts, nowMs);

  const dueLearnNow: Card[] = [];
  const learnAhead: Card[] = [];
  const dueReviews: Card[] = [];
  const dueNew: Card[] = [];
  let minFutureLearnDue: number | null = null;

  for (const raw of cards) {
    if (!subIds.has(raw.deckId)) continue;
    const c = normalizeBuriedCard(raw, todayDay);
    if (c.queue === -1 || c.queue === -2) continue;
    if (c.queue === 1) {
      if (c.due <= nowMs) {
        dueLearnNow.push(c);
      } else if (c.due <= nowMs + rootOpts.learnAheadMinutes * 60_000) {
        learnAhead.push(c);
      } else if (minFutureLearnDue === null || c.due < minFutureLearnDue) {
        minFutureLearnDue = c.due;
      }
    } else if (c.queue === 2 && c.due <= todayDay) {
      dueReviews.push(c);
    } else if (c.queue === 0) {
      dueNew.push(c);
    }
  }

  dueLearnNow.sort((a, b) => a.due - b.due);
  if (dueLearnNow.length > 0) {
    return { card: dueLearnNow[0], counts, nextLearnWaitMs: null };
  }

  dueReviews.sort((a, b) => a.due - b.due || a.id - b.id);
  dueNew.sort((a, b) => a.due - b.due || a.id - b.id);

  const canReview = counts.reviewCount > 0 && dueReviews.length > 0;
  const canNew = counts.newCount > 0 && dueNew.length > 0;

  if (canNew && (!canReview || studiedInSession % preferNewEvery === 0)) {
    return { card: dueNew[0], counts, nextLearnWaitMs: null };
  }
  if (canReview) {
    return { card: dueReviews[0], counts, nextLearnWaitMs: null };
  }
  if (canNew) {
    return { card: dueNew[0], counts, nextLearnWaitMs: null };
  }

  learnAhead.sort((a, b) => a.due - b.due);
  if (learnAhead.length > 0) {
    return { card: learnAhead[0], counts, nextLearnWaitMs: null };
  }

  return {
    card: null,
    counts,
    nextLearnWaitMs: minFutureLearnDue ? Math.max(0, minFutureLearnDue - nowMs) : null,
  };
}
