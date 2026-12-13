import React, { useEffect, useRef } from 'react';

interface CardFrameProps {
  html: string;
  css: string;
  isDark: boolean;
  onPlaySound: (filename: string) => void;
  onTypeChange?: (value: string) => void;
}

export const CardFrame: React.FC<CardFrameProps> = ({
  html,
  css,
  isDark,
  onPlaySound,
  onTypeChange,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    if (!shadowRef.current) {
      shadowRef.current = hostRef.current.attachShadow({ mode: 'open' });
    }
    const shadow = shadowRef.current;

    const baseCss = `
      :host { display: block; width: 100%; }
      .card {
        font-family: -apple-system, BlinkMacSystemFont, "Roboto", sans-serif;
        font-size: 20px;
        text-align: center;
        color: ${isDark ? '#ececec' : '#212121'};
        background: transparent;
        line-height: 1.5;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      img { max-width: 100%; height: auto; border-radius: 6px; }
      hr#answer { border: none; border-top: 1px solid ${isDark ? '#3a3a3a' : '#dcdcdc'}; margin: 16px 0; }
      ruby rt { font-size: 0.58em; opacity: 0.85; }
      .cloze { font-weight: bold; color: ${isDark ? '#64b5f6' : '#1e88e5'}; }
      .anki-audio-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        border-radius: 50%;
        border: none;
        background: ${isDark ? '#2a3b4c' : '#e3f2fd'};
        color: ${isDark ? '#64b5f6' : '#1976d2'};
        font-size: 14px;
        cursor: pointer;
        vertical-align: middle;
        margin: 2px 4px;
      }
      .anki-audio-btn:active { transform: scale(0.94); }
      .hint { color: ${isDark ? '#64b5f6' : '#1976d2'}; text-decoration: underline; font-size: 0.85em; cursor: pointer; }
      .typeans {
        width: 90%;
        max-width: 340px;
        padding: 10px 12px;
        font-size: 18px;
        border-radius: 8px;
        border: 1px solid ${isDark ? '#555' : '#ccc'};
        background: ${isDark ? '#222' : '#fff'};
        color: ${isDark ? '#fff' : '#111'};
        text-align: center;
      }
      .typeGood { background: #c8e6c9; color: #1b5e20; padding: 1px 2px; }
      .typeBad { background: #ffcdd2; color: #b71c1c; padding: 1px 2px; }
      .typeMissed { background: #e0e0e0; color: #424242; padding: 1px 2px; }
    `;

    const themeClasses = isDark ? 'card nightMode night_mode' : 'card';
    shadow.innerHTML = `<style>${baseCss}\n${css}</style><div class="${themeClasses}">${html}</div>`;

    const handleClick = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const audioBtn = target.closest('.anki-audio-btn') as HTMLElement | null;
      if (audioBtn?.dataset.sound) {
        e.preventDefault();
        onPlaySound(audioBtn.dataset.sound);
        return;
      }
      const hintLink = target.closest('.hint') as HTMLElement | null;
      if (hintLink) {
        e.preventDefault();
        const next = hintLink.nextElementSibling as HTMLElement | null;
        if (next && next.classList.contains('hint-content')) {
          next.hidden = false;
          hintLink.style.display = 'none';
        }
      }
    };

    const handleInput = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (target?.dataset.typeans && onTypeChange) {
        onTypeChange(target.value);
      }
    };

    shadow.addEventListener('click', handleClick);
    shadow.addEventListener('input', handleInput);
    return () => {
      shadow.removeEventListener('click', handleClick);
      shadow.removeEventListener('input', handleInput);
    };
  }, [html, css, isDark, onPlaySound, onTypeChange]);

  return <div ref={hostRef} />;
};
