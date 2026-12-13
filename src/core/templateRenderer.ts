import { Card, Note, NoteType } from '../types';

export interface RenderedCard {
  frontHtml: string;
  backHtml: string;
  css: string;
  frontSounds: string[];
  backSounds: string[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function isFieldNonEmpty(val: string | undefined): boolean {
  if (!val) return false;
  if (val.includes('[sound:') || val.includes('<img')) return true;
  return stripHtml(val).length > 0;
}

function furiganaToRuby(text: string): string {
  return text.replace(
    /(^|[\s>])([^\s<>[\]]+)\[([^\]]+)\]/g,
    (_m, pre, base, reading) => `${pre}<ruby>${base}<rt>${reading}</rt></ruby>`
  );
}

function extractKana(text: string): string {
  return text.replace(
    /([^\s<>[\]]+)\[([^\]]+)\]/g,
    (_m, _base, reading) => reading
  );
}

function extractKanji(text: string): string {
  return text.replace(
    /([^\s<>[\]]+)\[([^\]]+)\]/g,
    (_m, base) => base
  );
}

function renderCloze(text: string, targetOrd: number, isBack: boolean): string {
  const targetNum = targetOrd + 1;
  return text.replace(
    /\{\{c(\d+)::([\s\S]*?)(?:::(.*?))?\}\}/g,
    (_m, numStr, answer, hint) => {
      const num = Number(numStr);
      if (num !== targetNum) return answer;
      if (isBack) {
        return `<span class="cloze">${answer}</span>`;
      }
      const placeholder = hint ? `[${hint}]` : '[...]';
      return `<span class="cloze">${placeholder}</span>`;
    }
  );
}

function renderTypeDiff(expectedRaw: string, typedRaw: string): string {
  const expected = stripHtml(expectedRaw);
  const typed = typedRaw.trim();
  if (!typed) {
    return `<div class="typeans-diff"><span class="typeMissed">${expected}</span></div>`;
  }
  if (typed === expected) {
    return `<div class="typeans-diff"><span class="typeGood">${typed}</span></div>`;
  }
  let out = '<div class="typeans-diff">';
  const maxLen = Math.max(expected.length, typed.length);
  for (let i = 0; i < maxLen; i++) {
    const e = expected[i] ?? '';
    const t = typed[i] ?? '';
    if (e === t) {
      out += `<span class="typeGood">${t}</span>`;
    } else if (t) {
      out += `<span class="typeBad">${t}</span>`;
    } else {
      out += `<span class="typeMissed">${e}</span>`;
    }
  }
  out += `</div><div class="typeans-expected">${expected}</div>`;
  return out;
}

function processConditionals(
  template: string,
  fieldMap: Record<string, string>
): string {
  let result = template.replace(/\{\{![\s\S]*?\}\}/g, '');
  let prev = '';
  let guard = 0;
  while (result !== prev && guard++ < 15) {
    prev = result;
    result = result.replace(
      /\{\{([#^])([^{}]+?)\}\}([\s\S]*?)\{\{\/\2\}\}/g,
      (_m, kind, rawName, body) => {
        const name = rawName.trim();
        const nonEmpty = isFieldNonEmpty(fieldMap[name]);
        if (kind === '#') return nonEmpty ? body : '';
        return !nonEmpty ? body : '';
      }
    );
  }
  return result;
}

function substituteTags(
  template: string,
  fieldMap: Record<string, string>,
  meta: {
    deckName: string;
    subdeckName: string;
    noteTypeName: string;
    templateName: string;
    tags: string[];
    cardOrd: number;
    isBack: boolean;
    frontSideHtml?: string;
    typedAnswer?: string;
  }
): string {
  return template.replace(/\{\{([^{}]+)\}\}/g, (_m, rawTag) => {
    const tag = rawTag.trim();
    if (tag === 'FrontSide') return meta.frontSideHtml ?? '';
    if (tag === 'Tags') return meta.tags.join(' ');
    if (tag === 'Deck') return meta.deckName;
    if (tag === 'Subdeck') return meta.subdeckName;
    if (tag === 'Type') return meta.noteTypeName;
    if (tag === 'Card') return meta.templateName;

    const colonIdx = tag.indexOf(':');
    if (colonIdx !== -1) {
      const filtersPart = tag.slice(0, colonIdx);
      const fieldName = tag.slice(colonIdx + 1).trim();
      let val = fieldMap[fieldName] ?? '';
      const filters = filtersPart.split(':').map((f: string) => f.trim());
      for (const filter of filters) {
        if (filter === 'furigana') val = furiganaToRuby(val);
        else if (filter === 'kana') val = extractKana(val);
        else if (filter === 'kanji') val = extractKanji(val);
        else if (filter === 'text') val = stripHtml(val);
        else if (filter === 'cloze') val = renderCloze(val, meta.cardOrd, meta.isBack);
        else if (filter === 'hint') {
          if (!isFieldNonEmpty(val)) return '';
          return `<a class="hint" href="#" onclick="return false;">Показать ${fieldName}</a><div class="hint-content" hidden>${val}</div>`;
        } else if (filter === 'type') {
          if (!meta.isBack) {
            return `<input type="text" class="typeans" data-typeans="1" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${(meta.typedAnswer ?? '').replace(/"/g, '&quot;')}" />`;
          }
          return renderTypeDiff(val, meta.typedAnswer ?? '');
        }
      }
      return val;
    }

    return fieldMap[tag] ?? '';
  });
}

function extractAndReplaceSounds(html: string): { html: string; sounds: string[] } {
  const sounds: string[] = [];
  const replaced = html.replace(/\[sound:([^\]]+)\]/g, (_m, filename) => {
    const clean = String(filename).trim();
    sounds.push(clean);
    const escaped = clean.replace(/"/g, '&quot;');
    return `<button type="button" class="anki-audio-btn" data-sound="${escaped}" aria-label="Play audio">▶</button>`;
  });
  return { html: replaced, sounds };
}

export function renderCardContent(
  card: Card,
  note: Note,
  noteType: NoteType,
  deckName: string,
  typedAnswer = ''
): RenderedCard {
  const fieldMap: Record<string, string> = {};
  noteType.fields.forEach((name, idx) => {
    fieldMap[name] = note.fields[idx] ?? '';
  });

  const tmpl =
    noteType.templates.find((t) => t.ord === card.ord) ??
    noteType.templates[0] ?? {
      name: 'Card 1',
      ord: 0,
      qfmt: noteType.fields[0] ? `{{${noteType.fields[0]}}}` : '',
      afmt: noteType.fields[1] ? `{{FrontSide}}<hr id="answer">{{${noteType.fields[1]}}}` : '{{FrontSide}}',
    };

  const parts = deckName.split('::');
  const subdeckName = parts[parts.length - 1] ?? deckName;

  const frontCond = processConditionals(tmpl.qfmt, fieldMap);
  const frontRaw = substituteTags(frontCond, fieldMap, {
    deckName,
    subdeckName,
    noteTypeName: noteType.name,
    templateName: tmpl.name,
    tags: note.tags,
    cardOrd: card.ord,
    isBack: false,
    typedAnswer,
  });
  const frontProcessed = extractAndReplaceSounds(frontRaw);

  const backCond = processConditionals(tmpl.afmt, fieldMap);
  // Compute back-only sounds by substituting FrontSide as empty first, then full substitution
  const backOnlyRaw = substituteTags(backCond, fieldMap, {
    deckName,
    subdeckName,
    noteTypeName: noteType.name,
    templateName: tmpl.name,
    tags: note.tags,
    cardOrd: card.ord,
    isBack: true,
    frontSideHtml: '',
    typedAnswer,
  });
  const backOnlySounds = extractAndReplaceSounds(backOnlyRaw).sounds;

  const backRaw = substituteTags(backCond, fieldMap, {
    deckName,
    subdeckName,
    noteTypeName: noteType.name,
    templateName: tmpl.name,
    tags: note.tags,
    cardOrd: card.ord,
    isBack: true,
    frontSideHtml: frontProcessed.html,
    typedAnswer,
  });
  const backProcessed = extractAndReplaceSounds(backRaw);

  return {
    frontHtml: frontProcessed.html,
    backHtml: backProcessed.html,
    css: noteType.css,
    frontSounds: frontProcessed.sounds,
    backSounds: backOnlySounds,
  };
}

/** Resolve <img src="..."> media filenames to blob: URLs from IndexedDB */
export async function resolveMediaUrlsInHtml(
  html: string,
  getBlob: (name: string) => Promise<Blob | null>,
  createdUrls: string[]
): Promise<string> {
  const matches = [...html.matchAll(/\bsrc=(["'])([^"']+)\1/gi)];
  if (matches.length === 0) return html;

  const replacements = new Map<string, string>();
  for (const m of matches) {
    const rawSrc = m[2];
    if (
      rawSrc.startsWith('http://') ||
      rawSrc.startsWith('https://') ||
      rawSrc.startsWith('data:') ||
      rawSrc.startsWith('blob:')
    ) {
      continue;
    }
    if (replacements.has(rawSrc)) continue;
    const decoded = decodeURIComponent(rawSrc);
    const blob = (await getBlob(decoded)) ?? (await getBlob(rawSrc));
    if (blob) {
      const url = URL.createObjectURL(blob);
      createdUrls.push(url);
      replacements.set(rawSrc, url);
    }
  }

  if (replacements.size === 0) return html;
  return html.replace(/\bsrc=(["'])([^"']+)\1/gi, (full, q, src) => {
    const url = replacements.get(src);
    return url ? `src=${q}${url}${q}` : full;
  });
}
