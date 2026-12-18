import React, { useMemo } from 'react';
import { Menu } from 'lucide-react';
import { Card, ReviewLog } from '../types';
import { getAnkiDayNumber } from '../core/scheduler';
import { Lang, translations } from '../i18n';

interface StatsViewProps {
  cards: Card[];
  revlogs: ReviewLog[];
  lang: Lang;
  onOpenDrawer: () => void;
}

export const StatsView: React.FC<StatsViewProps> = ({
  cards,
  revlogs,
  lang,
  onOpenDrawer,
}) => {
  const t = translations[lang];
  const todayDay = getAnkiDayNumber();

  const summary = useMemo(() => {
    const byDayCount = new Map<number, number>();
    let todayTimeMs = 0;
    let passed = 0;

    for (const r of revlogs) {
      byDayCount.set(r.dayNum, (byDayCount.get(r.dayNum) ?? 0) + 1);
      if (r.dayNum === todayDay) todayTimeMs += r.timeMs;
      if (r.rating >= 2) passed++;
    }

    const timeMins = Math.round(todayTimeMs / 60_000);
    const accuracy =
      revlogs.length > 0 ? Math.round((passed / revlogs.length) * 100) : 0;

    let streak = 0;
    let d = todayDay;
    if (!byDayCount.has(d) && byDayCount.has(d - 1)) d -= 1;
    while (byDayCount.has(d)) {
      streak++;
      d--;
    }

    const last7: { label: string; count: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const day = todayDay - i;
      const count = byDayCount.get(day) ?? 0;
      const dt = new Date(Date.now() - i * 86_400_000);
      last7.push({
        label: dt.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
          weekday: 'short',
        }),
        count,
      });
    }

    let cNew = 0,
      cLearn = 0,
      cYoung = 0,
      cMature = 0,
      cSusp = 0;
    for (const c of cards) {
      if (c.queue === -1) cSusp++;
      else if (c.state === 0) cNew++;
      else if (c.state === 1 || c.state === 3) cLearn++;
      else if (c.ivl >= 21) cMature++;
      else cYoung++;
    }

    return {
      todayCount: byDayCount.get(todayDay) ?? 0,
      timeMins,
      accuracy,
      streak,
      last7,
      maturity: { cNew, cLearn, cYoung, cMature, cSusp },
    };
  }, [cards, revlogs, todayDay, lang]);

  const maxBar = Math.max(1, ...summary.last7.map((x) => x.count));

  return (
    <>
      <header className="appbar">
        <button className="icon-btn" onClick={onOpenDrawer} aria-label="Menu">
          <Menu size={22} />
        </button>
        <div className="appbar-title">{t.statistics}</div>
      </header>

      <div className="deck-list-scroll" style={{ paddingBottom: 24 }}>
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-val">{summary.todayCount}</div>
            <div className="stat-lbl">{t.statsTodayCards}</div>
          </div>
          <div className="stat-card">
            <div className="stat-val">
              {summary.timeMins} {t.minShort}
            </div>
            <div className="stat-lbl">{t.statsTodayTime}</div>
          </div>
          <div className="stat-card">
            <div className="stat-val">{summary.accuracy}%</div>
            <div className="stat-lbl">{t.statsAccuracy}</div>
          </div>
          <div className="stat-card">
            <div className="stat-val">{summary.streak}</div>
            <div className="stat-lbl">{t.statsStreak}</div>
          </div>
        </div>

        <div style={{ padding: '0 12px 12px' }}>
          <div className="stat-card">
            <div style={{ fontWeight: 600, marginBottom: 12 }}>{t.statsLast7Days}</div>
            <svg viewBox="0 0 280 120" width="100%" height="120">
              {summary.last7.map((item, idx) => {
                const barH = Math.round((item.count / maxBar) * 78);
                const x = idx * 40 + 8;
                const y = 90 - barH;
                return (
                  <g key={idx}>
                    <rect
                      x={x}
                      y={y}
                      width={24}
                      height={Math.max(2, barH)}
                      rx={4}
                      fill="var(--primary)"
                    />
                    {item.count > 0 && (
                      <text
                        x={x + 12}
                        y={Math.max(10, y - 4)}
                        textAnchor="middle"
                        fontSize="9"
                        fill="var(--text-secondary)"
                      >
                        {item.count}
                      </text>
                    )}
                    <text
                      x={x + 12}
                      y={108}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--text-secondary)"
                    >
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div style={{ padding: '0 12px' }}>
          <div className="stat-card">
            <div style={{ fontWeight: 600, marginBottom: 10 }}>{t.statsMaturity}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.matureNew}</span>
                <strong style={{ color: 'var(--count-new)' }}>{summary.maturity.cNew}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.matureLearn}</span>
                <strong style={{ color: 'var(--count-learn)' }}>{summary.maturity.cLearn}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.matureYoung}</span>
                <strong style={{ color: 'var(--count-review)' }}>{summary.maturity.cYoung}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.matureMature}</span>
                <strong style={{ color: '#2e7d32' }}>{summary.maturity.cMature}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t.matureSuspended}</span>
                <strong style={{ color: 'var(--text-secondary)' }}>{summary.maturity.cSusp}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
