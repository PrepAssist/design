const FRONT_MATTER_KEYS = [
  'about the author',
  'about author',
  'preface',
  'foreword',
  'introduction to the book',
  'table of contents',
  'contents',
  'new chapters',
  'new appendices',
  'changes in this edition',
  'year-wise break-up',
  'year wise break up',
  'year-wise breakup',
  'acknowledgements',
  'acknowledgment',
  'bibliography',
  'index',
  'appendix',
  'appendices',
  'new appendices and chapters',
  'publisher',
  'copyright',
  'isbn',
  'edition',
  'printed by',
  'dedication',
  'preface to the',
  'note to the',
  'prologue',
  'epilogue',
  'year-wise break',
  'upsc marks',
  'upsc questions',
  'year-wise',
];

export function isFrontMatterKey(key: string): boolean {
  const k = key.toLowerCase().trim();
  return FRONT_MATTER_KEYS.some(fm => k.includes(fm));
}

export function parseObjectToMarkdown(val: unknown, depth = 1): string {
  if (!val) return '';
  if (typeof val === 'string') return val;

  if (Array.isArray(val)) {
    return val
      .map(item => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const keys = Object.keys(item as Record<string, unknown>).map(k => k.toLowerCase());
          if (keys.every(k => ['year', 'marks', 'questions', 'no', 'number'].includes(k))) {
            return '';
          }
        }
        if (typeof item === 'string') {
          const cleanItem = item.replace(/^[-*\u2022]\s*/, '').trim();
          return `- ${cleanItem}`;
        }
        return parseObjectToMarkdown(item, depth);
      })
      .filter(Boolean)
      .join('\n');
  }

  if (typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const lines: string[] = [];
    const keys = Object.keys(record).map(k => k.toLowerCase());
    if (
      keys.length <= 4 &&
      (keys.includes('title') || keys.includes('heading')) &&
      (keys.includes('content') || keys.includes('body') || keys.includes('description'))
    ) {
      const titleKey = Object.keys(record).find(k => k.toLowerCase() === 'title' || k.toLowerCase() === 'heading');
      const contentKey = Object.keys(record).find(
        k => k.toLowerCase() === 'content' || k.toLowerCase() === 'body' || k.toLowerCase() === 'description',
      );
      if (titleKey && contentKey) {
        const title = record[titleKey];
        const content = parseObjectToMarkdown(record[contentKey], depth + 1);
        if (typeof title === 'string') {
          return `### ${title}\n\n${content}`;
        }
      }
    }

    for (const [key, value] of Object.entries(record)) {
      if (isFrontMatterKey(key)) continue;

      if (
        ['notes', 'description', 'markdown', 'values'].includes(key.toLowerCase()) &&
        (Array.isArray(value) || typeof value === 'string')
      ) {
        const rendered = parseObjectToMarkdown(value, depth);
        if (rendered.trim()) lines.push(rendered);
        continue;
      }

      if (key.includes('ALLOWED SUBJECTS')) continue;

      if (depth === 1) {
        const rendered = parseObjectToMarkdown(value, depth + 1);
        if (rendered.trim()) lines.push(`## ${key}\n\n${rendered}`);
      } else if (typeof value === 'string' && value.trim()) {
        lines.push(`- **${key}:** ${value.trim()}`);
      } else if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
        const rendered = parseObjectToMarkdown(value, depth + 1);
        if (rendered.trim()) lines.push(`**${key}:**\n${rendered}`);
      } else if (value !== null && value !== undefined) {
        lines.push(`- **${key}:** ${String(value)}`);
      }
    }
    return lines.join('\n\n');
  }

  return String(val);
}

export function parsePythonDictFallback(raw: string): string {
  return raw
    .replace(/\{'([^']+)'\s*:\s*/g, '### $1\n\n')
    .replace(/,\s*'([^']+)'\s*:\s*/g, '\n\n### $1\n\n')
    .replace(/["']\s*,\s*["']/g, '\n- ')
    .replace(/[{}\[\]']/g, '')
    .trim();
}

export function parsePythonLiteralToMarkdown(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const text = raw.trim();

  if (text.startsWith('[') && text.endsWith(']')) {
    if (text.includes('{') && text.includes('}')) {
      return parsePythonDictFallback(text);
    }
    const items: string[] = [];
    const strRegex = /(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)")/g;
    let match: RegExpExecArray | null;
    while ((match = strRegex.exec(text)) !== null) {
      const val = (match[1] !== undefined ? match[1] : match[2]).replace(/\\'/g, "'").replace(/\\"/g, '"');
      const cleanVal = val.replace(/^[-*\u2022]\s*/, '').trim();
      if (cleanVal) items.push(`- ${cleanVal}`);
    }
    if (items.length > 0) return items.join('\n');
  }

  if (text.startsWith('{') && text.endsWith('}')) {
    const blocks: string[] = [];
    const pairRegex =
      /(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)")\s*:\s*(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|(\[[^\]]*\]|\{[^}]*\}))/g;
    let match: RegExpExecArray | null;
    while ((match = pairRegex.exec(text)) !== null) {
      const key = (match[1] !== undefined ? match[1] : match[2]).replace(/\\'/g, "'");
      const valStr = match[3] !== undefined ? match[3] : match[4] !== undefined ? match[4] : match[5];
      if (!valStr) continue;

      if (key.toLowerCase() !== 'notes' && key.toLowerCase() !== 'description') {
        blocks.push(`### ${key}\n`);
      }

      if (valStr.startsWith('[') && valStr.endsWith(']')) {
        const listItems: string[] = [];
        const itemRegex = /(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)")/g;
        let itemMatch: RegExpExecArray | null;
        while ((itemMatch = itemRegex.exec(valStr)) !== null) {
          const itemVal = (itemMatch[1] !== undefined ? itemMatch[1] : itemMatch[2]).replace(/\\'/g, "'");
          const cleanItem = itemVal.replace(/^[-*\u2022]\s*/, '').trim();
          if (cleanItem) listItems.push(`- ${cleanItem}`);
        }
        blocks.push(listItems.join('\n'));
      } else if (valStr.startsWith('{') && valStr.endsWith('}')) {
        blocks.push(parsePythonLiteralToMarkdown(valStr));
      } else {
        blocks.push(valStr.replace(/\\'/g, "'").replace(/\\"/g, '"').trim());
      }
    }
    if (blocks.length > 0) return blocks.join('\n\n');
  }

  return parsePythonDictFallback(text);
}

export function cleanPythonDictOrJsonToMarkdown(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      let jsonParsable = trimmed;
      if (trimmed.includes("'")) {
        jsonParsable = trimmed
          .replace(/'/g, '"')
          .replace(/True/g, 'true')
          .replace(/False/g, 'false')
          .replace(/None/g, 'null');
      }
      const parsed: unknown = JSON.parse(jsonParsable);
      return parseObjectToMarkdown(parsed);
    } catch {
      return parsePythonLiteralToMarkdown(trimmed);
    }
  }
  return raw;
}

export function cleanHtmlTagsToMarkdown(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let res = text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '...')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&nbsp;|&#160;/gi, ' ');

  res = res.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, c: string) => '\n# ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, c: string) => '\n## ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, c: string) => '\n### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, c: string) => '\n#### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, (_, c: string) => '\n##### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, (_, c: string) => '\n###### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');

  res = res.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c: string) => {
    const cleanLines = c.replace(/<p[^>]*>/gi, '').replace(/<\/p>/gi, '\n').trim().split('\n');
    return '\n' + cleanLines.map((l: string) => '> ' + l.trim()).join('\n') + '\n\n';
  });
  res = res.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  res = res.replace(/<a\s+[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, t: string) => `[${t.replace(/<[^>]+>/g, '').trim()}](${href.trim()})`);
  res = res.replace(/<img\s+[^>]*src=["']([^"']*)["'][^>]*\/?>/gi, (_, src: string) => `![](${src.trim()})`);
  res = res.replace(/<li[^>]*>\s*<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>\s*:?\s*([\s\S]*?)<\/li>/gi, (_, title: string, body: string) => '\n* **' + title.trim() + '**: ' + body.trim());
  res = res.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, item: string) => '\n* ' + item.trim());
  res = res.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');
  res = res.replace(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/gi, (_, t: string) => '**' + t + '**');
  res = res.replace(/<(?:i|em)>([\s\S]*?)<\/(?:i|em)>/gi, (_, t: string) => '*' + t + '*');
  res = res.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, t: string) => '`' + t + '`');
  res = res.replace(/<\/?mark[^>]*>/gi, '');
  res = res.replace(/<\/?span[^>]*>/gi, '');
  res = res.replace(/<\/p>/gi, '\n\n');
  res = res.replace(/<p[^>]*>/gi, '\n\n');
  res = res.replace(/<br\s*\/?>/gi, '\n');
  res = res.replace(/<\/?(?:div|section|article|header|footer|nav|aside|main|figure|figcaption|table|thead|tbody|tr|td|th)[^>]*>/gi, '\n');
  res = res.replace(/<[^>]+>/g, '');
  res = res.replace(/^>[ \t]*([^\s>])/gm, '> $1');
  res = res.replace(/[ \t]+/g, ' ');
  res = res.replace(/\n[ \t]+/g, '\n');
  res = res.replace(/\n{3,}/g, '\n\n');
  return res.trim();
}

export function sanitizeXrayMarkdown(content: string): string {
  if (!content || typeof content !== 'string') return '';
  let md = content.replace(/\\n/g, '\n').replace(/\\t/g, '  ').replace(/\\r/g, '');
  md = cleanHtmlTagsToMarkdown(md);
  md = md.replace(/([a-zA-Z])-\s*\n\s*([a-zA-Z])/g, '$1$2');
  md = md.replace(/^(?:(?:Here (?:is|are|have been)|Below (?:is|are)|Sure!?|Certainly!?)[^\n]*\n+)+/i, '');
  md = md.replace(/^---+\s*\n+/i, '');
  md = md.replace(/^#\s*(?:MODULE|CHAPTER|PART)\s+\d+[^:\n]*[:-]?\s*[^\n]*\n+/i, '');
  md = md.replace(/^[ \t]{4,}(?![-*•]|\d+[.)])/gm, '');
  md = md.replace(/<\/?mark[^>]*>/gi, '');
  md = md.replace(/^--#\s*/gm, '');
  md = md.replace(/^(#{1,2})\s+(\d+\.\d+\s+.*)/gm, (_, _p1: string, p2: string) => `### ${p2}`);
  md = md.replace(/^(#{4,})\s+/gm, '### ');
  md = md.replace(/^(\d+\.)\s*\n\s*/gm, '$1 ');
  md = md.replace(/\b(\w+)\s+\1\b/gi, '$1');

  const lines = md.split('\n');
  const normalizedLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const curr = lines[i];
    const trimmed = curr.trim();
    const isSpecial = /^#{1,6}\s|^[-*•]\s|^\d+[.)]\s|^>\s|^---|^\s*\||^\s*```/.test(trimmed);
    if (i > 0) {
      const prevTrimmed = lines[i - 1].trim();
      const prevIsSpecial = /^#{1,6}\s|^[-*•]\s|^\d+[.)]\s|^>\s|^---|^\s*\||^\s*```/.test(prevTrimmed);
      if (prevTrimmed && trimmed && !prevIsSpecial && !isSpecial) {
        normalizedLines[normalizedLines.length - 1] += ' ' + trimmed;
        continue;
      }
    }
    normalizedLines.push(curr);
  }
  return normalizedLines.join('\n').trim();
}

export function getMarkdownContent(content: string): string {
  if (!content || typeof content !== 'string') return '';
  const md = cleanPythonDictOrJsonToMarkdown(
    content.replace(/\\n/g, '\n').replace(/\\t/g, '  ').replace(/\\r/g, ''),
  );
  return sanitizeXrayMarkdown(md);
}

export function cleanRawFilenameToTitle(filename: string): string {
  if (!filename) return 'Study Note';
  let t = filename.replace(/\.[^/.]+$/, '');
  t = t.replace(/^\[(Extracted|Vault Data)\]\s*/i, '');
  t = t.replace(/[-_]+/g, ' ');
  t = t.replace(/[()[\]{}]/g, ' ');
  t = t.replace(/\b(19|20)\d{2}\b/g, '');
  t = t.replace(/\b(book|notes|pdf|document|scanned|converted|download|untitled)\b/gi, '');
  t = t.replace(/\bLakshmikant\b/gi, 'Laxmikanth');
  t = t.replace(/\bPolit\b/gi, 'Polity');
  t = t.replace(/\s+/g, ' ').trim();
  return t.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase()) || 'Study Note';
}

export function deriveAiNoteTitleFromContent(content: string, fallbackFilename?: string): string {
  if (!content) return fallbackFilename ? cleanRawFilenameToTitle(fallbackFilename) : 'Study Note';
  const headingMatches = content.match(/#{1,3}\s+([^\n#]+)/g);
  if (headingMatches && headingMatches.length > 0) {
    for (const h of headingMatches) {
      let title = h.replace(/^#{1,3}\s+/, '').trim();
      title = title.replace(/^(?:\d+[.)]\s*|[A-Z][.)]\s*|Chapter\s+\d+[:-]?\s*|Part\s+[IVXLCDM]+[:-]?\s*)/i, '').trim();
      title = title.replace(/[*_`]/g, '').trim();
      if (title.length >= 5 && title.length <= 90) {
        if (fallbackFilename) {
          const fn = fallbackFilename.toLowerCase();
          if ((fn.includes('lakshmikant') || fn.includes('polit')) && !title.toLowerCase().includes('polit')) {
            return `${title} (Polity)`;
          }
          if (fn.includes('economy') && !title.toLowerCase().includes('economy')) {
            return `${title} (Economy)`;
          }
          if (fn.includes('history') && !title.toLowerCase().includes('history')) {
            return `${title} (History)`;
          }
          if (fn.includes('geography') && !title.toLowerCase().includes('geography')) {
            return `${title} (Geography)`;
          }
        }
        return title;
      }
    }
  }
  const boldMatches = content.match(/\*\*([^*]{5,80})\*\*/g);
  if (boldMatches && boldMatches.length > 0) {
    const candidate = boldMatches[0].replace(/\*\*/g, '').replace(/[:-]$/, '').trim();
    if (candidate.length >= 5 && candidate.length <= 80) return candidate;
  }
  const baseFallback = (fallbackFilename || '').replace(/\.[^/.]+$/, '').trim();
  const isGenericMediaName = /^(?:\d{5,}|img[_-]?\d+|pxl[_-]?\d+|dcim[_-]?\d+|screenshot[_-]?\d+|shared_image.*)$/i.test(baseFallback);
  if (!fallbackFilename || isGenericMediaName) {
    const firstLine = content
      .split('\n')
      .map(l => l.replace(/^[-*#>\s`]+/, '').replace(/[*_`]/g, '').trim())
      .find(l => l.length >= 5);
    if (firstLine) {
      return firstLine.length > 64 ? `${firstLine.slice(0, 61).trim()}…` : firstLine;
    }
  }
  return fallbackFilename ? cleanRawFilenameToTitle(fallbackFilename) : 'Study Note';
}

export function formatNoteTitle(title: string): string {
  if (!title) return 'Untitled';
  let cleanTitle = title;
  let isSystemGenerated = false;
  if (cleanTitle.startsWith('[Extracted] ')) {
    cleanTitle = cleanTitle.replace('[Extracted] ', '');
    isSystemGenerated = true;
  }
  if (cleanTitle.startsWith('[Vault Data] ')) {
    cleanTitle = cleanTitle.replace('[Vault Data] ', '');
    isSystemGenerated = true;
  }
  if (cleanTitle.includes('_') || cleanTitle.includes('(') || cleanTitle.includes(')')) {
    isSystemGenerated = true;
  }
  if (isSystemGenerated) {
    let subject = '';
    if (cleanTitle.includes(' - ')) {
      const parts = cleanTitle.split(' - ');
      subject = parts[1] || '';
      cleanTitle = parts[0] || '';
    }
    cleanTitle = cleanRawFilenameToTitle(cleanTitle);
    if (subject) {
      const cleanSub = subject.replace(/[-_]/g, ' ').trim();
      if (!cleanTitle.toLowerCase().includes(cleanSub.toLowerCase())) {
        cleanTitle = `${cleanTitle} (${cleanSub})`;
      }
    }
  }
  return cleanTitle;
}

export function trimIncompleteTrailingSentence(text: string): string {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/(?:^|\n)#{1,6}\s+[^\n]+$/.test(trimmed) || /[|`]$/.test(trimmed)) return trimmed;
  if (/[.!?]["'”’)\]}]*$/.test(trimmed)) return trimmed;
  const lastLineMatch = trimmed.match(/(?:^|\n)([-*•]|\d+[.)])\s+([^\n]+)$/);
  if (lastLineMatch) {
    const listContent = lastLineMatch[2].trim();
    if (listContent && !/[.!?]$/.test(listContent)) return trimmed + '.';
    return trimmed;
  }
  const match = trimmed.match(/^([\s\S]*[.!?]["'”’)\]}]*)(?:[\s\S]*)$/);
  if (match && match[1] && match[1].trim().length >= 25) {
    const validBody = match[1].trim();
    const dangling = trimmed.slice(match[1].length).trim();
    if (dangling && !dangling.startsWith('#') && !dangling.startsWith('|') && !dangling.startsWith('```')) {
      return validBody;
    }
  }
  if (/^[a-zA-Z0-9]/.test(trimmed) && !/[.!?]$/.test(trimmed)) return trimmed + '.';
  return trimmed;
}

/**
 * Converts Markdown into the limited HTML tag subset supported by `RichText` (`<h4>`, `<h5>`, `<p>`, `<ul>`, `<ol>`, `<li>`, `<b>`, `<i>`, `<br>`).
 */
export function markdownToRichHtml(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const formatInline = (s: string) =>
    escapeHtml(s)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*([^*]+)\*/g, '<i>$1</i>')
      .replace(/`([^`]+)`/g, '<b>$1</b>');

  const lines = getMarkdownContent(raw).split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      out.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      out.push('</ol>');
      inOl = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }
    const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      closeLists();
      const tag = hMatch[1].length <= 2 ? 'h4' : 'h5';
      out.push(`<${tag}>${formatInline(hMatch[2])}</${tag}>`);
      continue;
    }
    const ulMatch = trimmed.match(/^[-*\u2022]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul>');
        inUl = true;
      }
      out.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol>');
        inOl = true;
      }
      out.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    out.push(`<p>${formatInline(trimmed)}</p>`);
  }
  closeLists();
  return out.join('');
}
