// Source: PrepAssist.html L6939-L6949 (cmdk: draw)
// The search sheet's matching, as pure logic: what draw() puts in #cmdRes for the input value.
import { ARTICLES, INLINE_draw_L6943, TOOLS } from '../../../data';
import type { ArticlesItem, ToolsItem } from '../../../data';
import { getLiveCurrentAffairs, getLiveNotesSystem, getLiveReels } from '../../../services/bootstrap';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';
import { getS } from '../../../store';

export interface SearchReelHit {
  id: string;
  index: number;
  t: string;
  k: string;
  d: string;
  s: string;
}

export interface SearchResult {
  tools: ToolsItem[];
  /** [title, subtitle, data-act] */
  topics: (readonly string[])[];
  arts: ArticlesItem[];
  reels: SearchReelHit[];
  /** `v` as draw() computed it (lower-cased, trimmed), for the "Nothing found" line. */
  v: string;
}

export function search(value: string): SearchResult {
  const v = value.toLowerCase().trim();
  const m = (x: string): boolean => !v || x.toLowerCase().includes(v);
  const tools = TOOLS.filter(x => m(x.n + ' ' + x.d));
  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const caSource = liveMode ? getLiveCurrentAffairs() : ARTICLES;
  const arts = caSource.filter(a => m(a.t + ' ' + a.topic)).slice(0, liveMode ? 5 : 3);

  if (!liveMode) {
    const topics = INLINE_draw_L6943.filter(x => m(x[0] + x[1]));
    return { tools, topics, arts, reels: [], v };
  }

  const s = getS();
  const seen = new Set<string>();
  const combined: (readonly string[])[] = [];
  const pushTopic = (title: string, sub: string, actionStr: string) => {
    const key = String(title || '').trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    combined.push([title, sub, actionStr]);
  };

  Object.entries(s.NT || {}).forEach(([folderKey, notes]) => {
    if (!Array.isArray(notes)) return;
    notes.forEach(note => {
      pushTopic(note.t, `Cloud Note · ${note.p || folderKey}`, `push:ntNote:${note.id}`);
    });
  });
  getLiveNotesSystem().forEach(note => {
    pushTopic(note.title, `Compendium · ${note.subject}`, `push:note2:${note.id}`);
  });
  s.maps.forEach(mp => {
    pushTopic(mp.t, `Mindmap · ${mp.d || `${mp.n} branches`}`, `push:mindmap:${mp.id}`);
  });
  s.DOCS.forEach(d => {
    pushTopic(d.t, `Vault · ${d.m || d.k}`, 'push:cloud');
  });

  const topics = combined.filter(x => m(x[0] + ' ' + x[1])).slice(0, 8);
  const reels = getLiveReels()
    .map((reel, index) => ({
      id: reel.id,
      index,
      t: reel.t,
      k: reel.k,
      d: reel.d,
      s: reel.s,
    }))
    .filter(reel => m(`${reel.t} ${reel.k} ${reel.s}`))
    .slice(0, 5);

  return { tools, topics, arts, reels, v };
}

export const isEmpty = (r: SearchResult): boolean =>
  !r.tools.length && !r.topics.length && !r.arts.length && !r.reels.length;
