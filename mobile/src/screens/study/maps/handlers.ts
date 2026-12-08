// Source: PrepAssist.html L7028 (A.mm), L8208-L8213 (A.mmTry, A.mmGo, A.mmOpen), L8175-L8178 (A.svAdd, A.svSave, A.svRm, A.svRmL), L7599-L7603 (A.caCal, A.caPick, A.caMon, A.caRecent, A.caDone)
// Handlers of the study area's maps group. Merged into src/actions/study.ts. Must not import src/actions at load.
// refreshTop() / refreshAll() / renderLearn() / renderCurrent() of the HTML are store-driven re-renders here.
import { doc, setDoc } from 'firebase/firestore';
import type { HandlerMap } from '../../../actions/types';
import { isoD, parseD, today } from '../../../env/clock';
import { closeSheet, openSheet, push, toast } from '../../../navigation/nav';
import { generateMindmapAPI, notesExtractUrlAPI } from '../../../services/api';
import { ensureCurrentAffairsForDate, getLiveSavedArticles, setLiveMindmap } from '../../../services/bootstrap';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { db } from '../../../services/firebase';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { deleteSavedArticleDb, mapMindmapToStoreItem, saveArticleDb, saveMindmapDb } from '../../../services/sync';
import { scrollTab } from '../../../shell/tabScroll';
import { getS, setS } from '../../../store';
import { fmtShort } from '../common/current';
import { makeSavedLink, type SavedLink } from './mapsLogic';

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export interface ArticleContentValidation {
  valid: boolean;
  isValid: boolean;
  reason?: 'FIREWALL' | 'TOO_SHORT' | 'EMPTY';
  message: string;
}

const FIREWALL_KEYWORDS = [
  'cloudflare',
  'just a moment',
  'cf-ray',
  'attention required',
  'access denied',
  '403 forbidden',
  'security check',
  'verify you are human',
  'verifying you are human',
  'perimeterx',
  'incapsula',
  'ddos-guard',
  'bot detection',
  'turnstile',
  'firewall security',
  'shieldsquare',
  'imperva',
  'akamai',
  'please enable cookies',
  'enable javascript and cookies',
  'enable javascript',
  'checking your browser',
  'sign in to continue',
  'log in to continue',
  'subscribe to read',
  'subscription required',
  'create a free account to continue',
];

export function validateArticleContent(text?: string | null): ArticleContentValidation {
  if (!text || !text.trim()) {
    return { valid: false, isValid: false, reason: 'EMPTY', message: 'No content extracted.' };
  }
  const cleaned = text.trim();
  const lower = cleaned.toLowerCase();
  if (FIREWALL_KEYWORDS.some(kw => lower.includes(kw))) {
    return {
      valid: false,
      isValid: false,
      reason: 'FIREWALL',
      message: 'This webpage is protected by firewall security (Cloudflare, anti-bot verification, login gate, or paywall).',
    };
  }
  if (cleaned.length < 500) {
    return {
      valid: false,
      isValid: false,
      reason: 'TOO_SHORT',
      message: 'Extracted content contains less than 500 characters.',
    };
  }
  return { valid: true, isValid: true, message: 'Valid content' };
}

export function diagnoseExtractionError(err: unknown): {
  reason: 'FIREWALL' | 'TOO_SHORT' | 'INVALID_URL';
  title: string;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('404') || lower.includes('not found')) {
    return {
      reason: 'INVALID_URL',
      title: 'Article Page Not Found (404)',
      message: 'The website is online, but this specific article URL was not found (HTTP 404).',
    };
  }
  if (lower.includes('media') || lower.includes('image')) {
    return {
      reason: 'INVALID_URL',
      title: 'Media Link Detected',
      message: 'This link points to an image or media file rather than a readable text article.',
    };
  }
  if (lower.includes('invalid') || lower.includes('network request failed') || lower.includes('network timed out')) {
    return {
      reason: 'INVALID_URL',
      title: 'Invalid Webpage Link',
      message: 'The link is invalid or could not be reached. Check the URL and try again.',
    };
  }
  if (lower.includes('insufficient_content') || lower.includes('less than') || lower.includes('short')) {
    return {
      reason: 'TOO_SHORT',
      title: 'Content Restricted',
      message: 'Extracted less than 500 characters of readable text. The page may be paywalled or require login.',
    };
  }
  return {
    reason: 'FIREWALL',
    title: 'Firewall Security Detected',
    message: 'This webpage is protected by website security (Cloudflare, anti-bot challenge, or paywall).',
  };
}

export async function extractSavedLinks(
  links: SavedLink[],
  onStep?: (stepIndex: number) => void,
): Promise<{
  ok: boolean;
  content?: string;
  title?: string;
  errorTitle?: string;
  errorMessage?: string;
}> {
  if (links.length === 0) {
    return { ok: false, errorTitle: 'No Links Selected', errorMessage: 'Select at least one saved link.' };
  }
  const live = isLiveSession() && !isDemoHarnessMode();
  const uid = getCurrentUid();
  if (!live || !uid) {
    return {
      ok: true,
      title: links.length > 1 ? `Merged Notes (${links.length} articles)` : links[0].t,
      content: links.map(l => `## ${l.t}\n\nSource: ${l.u}\n\nSummary preview available offline in live mode.`).join('\n\n---\n\n'),
    };
  }

  const isMerge = links.length > 1;
  let charged = false;
  if (isMerge) {
    try {
      await deductCredit(uid, CREDIT_COSTS.noteMerge, `Saved Articles Merge (${links.length})`);
      charged = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err), 'x');
      return { ok: false, errorTitle: 'Insufficient Credits', errorMessage: toFriendlyError(err) };
    }
  }

  try {
    onStep?.(1);
    const parts: string[] = [];
    const rawList = getLiveSavedArticles();
    for (const link of links) {
      const existing = rawList.find(a => a.url === link.u);
      let text = existing?.content || '';
      let val = validateArticleContent(text);
      if (!val.isValid) {
        const res = await notesExtractUrlAPI(link.u);
        text = (res.text || '').trim();
        val = validateArticleContent(text);
        if (!val.isValid) {
          const recId = existing?.id || `link_${Date.now().toString(36)}`;
          saveArticleDb(
            {
              id: recId,
              title: res.pageTitle || link.t,
              url: link.u,
              savedAt: existing?.savedAt || Date.now(),
              content: text || undefined,
            },
            uid,
          ).catch(() => {});
          if (charged) {
            await refundCredit(uid, CREDIT_COSTS.noteMerge, 'Merge blocked by source restriction').catch(() => {});
            charged = false;
          }
          return {
            ok: false,
            errorTitle: val.reason === 'FIREWALL' ? 'Firewall Security Detected' : 'Content Restricted',
            errorMessage: val.message,
          };
        }
        const recId = existing?.id || `link_${Date.now().toString(36)}`;
        saveArticleDb(
          {
            id: recId,
            title: res.pageTitle || link.t,
            url: link.u,
            savedAt: existing?.savedAt || Date.now(),
            content: text,
            extractedAt: Date.now(),
          },
          uid,
        ).catch(() => {});
      }
      parts.push(isMerge ? `## ${link.t}\n\n${text}` : text);
    }
    onStep?.(2);
    return {
      ok: true,
      title: isMerge ? `Merged: ${links.map(l => l.dom).slice(0, 2).join(' + ')}` : links[0].t,
      content: parts.join('\n\n---\n\n'),
    };
  } catch (err) {
    if (charged) {
      await refundCredit(uid, CREDIT_COSTS.noteMerge, 'Saved articles merge failed').catch(() => {});
    }
    const diag = diagnoseExtractionError(err);
    return { ok: false, errorTitle: diag.title, errorMessage: diag.message };
  }
}

/** A.mmGo (L8209) */
async function mmGo(): Promise<void> {
  if (getS().mmBusy) return;
  const t = getS().mmIn.trim();
  if (!t) {
    toast('Enter a topic to map', 'x');
    return;
  }
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    const me = getS().me;
    if (me.credits < 3) {
      openSheet('lowCredits');
      return;
    }
    setS(s => ({
      me: { ...s.me, credits: s.me.credits - 3, ledger: [{ t: 'AI Mindmap · ' + t, d: fmtShort(today()), v: -3 }, ...s.me.ledger] },
      mmBusy: t,
    }));
    await wait(1600);
    // S.maps.unshift(…); refreshTop() redraws the mindmaps page (empty input, empty #mmBusy); then push
    setS(s => ({ maps: [{ t, d: fmtShort(today()), n: 6, id: t }, ...s.maps], mmBusy: null, mmIn: '' }));
    push('mindmap', t);
    return;
  }

  try {
    await deductCredit(uid, CREDIT_COSTS.mindmap, `AI Mindmap · ${t}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
    else toast(toFriendlyError(err), 'x');
    return;
  }

  setS({ mmBusy: t });
  try {
    const res = await generateMindmapAPI(t);
    const id = `mm_${Date.now().toString(36)}`;
    const record = { id, topic: t, mapData: res.mapData, createdAt: Date.now() };
    await saveMindmapDb(record, uid);
    setLiveMindmap(record);
    setS(s => ({ maps: [mapMindmapToStoreItem(record), ...s.maps], mmBusy: null, mmIn: '' }));
    push('mindmap', id);
  } catch (err) {
    setS({ mmBusy: null });
    await refundCredit(uid, CREDIT_COSTS.mindmap, 'Mindmap generation failed').catch(() => {});
    toast(toFriendlyError(err, 'Could not generate mindmap.'), 'x');
  }
}

export const handlers: HandlerMap = {
  mm: i => setS(s => ({ mmPick: { i: Number(i), n: s.mmPick.n + 1 } })),
  mmTry: t => {
    setS({ mmIn: t ?? '' });
    mmGo().catch(() => undefined);
  },
  mmGo: () => {
    mmGo().catch(() => undefined);
  },
  mmOpen: i => {
    const m = getS().maps[Number(i)];
    if (!m) return;
    push('mindmap', m.id);
  },

  svAdd: () => {
    setS({ svUrl: '', svT: '' });
    openSheet('savedAddLink');
  },
  svSave: () => {
    const s = getS();
    const link = makeSavedLink(s.svUrl, s.svT, today());
    if (!link) {
      toast('Paste a full link starting with https://', 'x');
      return;
    }
    const live = isLiveSession() && !isDemoHarnessMode();
    if (live && s.savedLinks.some(x => x.u.toLowerCase() === link.u.toLowerCase())) {
      closeSheet();
      toast('Article already saved', 'bookmark');
      return;
    }
    setS(x => ({ savedLinks: [link, ...x.savedLinks] }));
    closeSheet();
    toast('Link saved', 'bookmark');

    const uid = getCurrentUid();
    if (live && uid) {
      const id = `link_${Date.now().toString(36)}`;
      saveArticleDb({ id, title: link.t, url: link.u, savedAt: Date.now() }, uid)
        .then(() => notesExtractUrlAPI(link.u).catch(() => null))
        .then(extracted => {
          if (extracted?.text) {
            const val = validateArticleContent(extracted.text);
            saveArticleDb(
              {
                id,
                title: extracted.pageTitle || link.t,
                url: link.u,
                savedAt: Date.now(),
                content: extracted.text,
                ...(val.isValid ? { extractedAt: Date.now() } : {}),
              },
              uid,
            ).catch(() => {});
          }
        })
        .catch(() => {});
    }
  },
  svRm: id => {
    setS(s => {
      const saved = new Set(s.saved);
      saved.delete(id ?? '');
      return { saved };
    });
    toast('Removed from saved', 'bookmark');
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid && id) {
      setDoc(doc(db, 'users', uid), { savedArticleIds: [...getS().saved] }, { merge: true }).catch(() => {});
      const raw = getLiveSavedArticles().find(
        a => a.id === `art_${id}` || a.id === id || a.url === `https://prepassist.in/current/${id}`,
      );
      deleteSavedArticleDb(raw ? raw.id : `art_${id}`).catch(() => {});
    }
  },
  svRmL: i => {
    const idx = Number(i);
    const link = getS().savedLinks[idx];
    setS(s => ({ savedLinks: s.savedLinks.filter((_, k) => k !== idx) }));
    if (isLiveSession() && !isDemoHarnessMode() && link) {
      const raw = getLiveSavedArticles().find(a => a.url === link.u);
      if (raw) deleteSavedArticleDb(raw.id).catch(() => {});
    }
  },

  caCal: () => {
    const tmp = parseD(getS().ca.date);
    setS({ caTmp: tmp, caView: new Date(tmp.getFullYear(), tmp.getMonth(), 1) });
    if (isLiveSession() && !isDemoHarnessMode()) {
      ensureCurrentAffairsForDate(isoD(tmp)).catch(() => {});
    }
    openSheet('editionCalendar');
  },
  caPick: d => {
    const tmp = parseD(d ?? '');
    setS({ caTmp: tmp, caView: new Date(tmp.getFullYear(), tmp.getMonth(), 1) });
    if (isLiveSession() && !isDemoHarnessMode()) {
      ensureCurrentAffairsForDate(isoD(tmp)).catch(() => {});
    }
  },
  caMon: n => {
    const v = getS().caView;
    const nv = new Date(v.getFullYear(), v.getMonth() + Number(n), 1);
    if (nv > today()) return;
    setS({ caView: nv });
  },
  caRecent: () => {
    setS(s => ({ ca: { ...s.ca, date: isoD(today()), browseAll: false } }));
    closeSheet();
    toast('Showing today’s edition', 'current');
  },
  caDone: () => {
    setS(s => ({ ca: { ...s.ca, date: isoD(s.caTmp), browseAll: false } }));
    closeSheet();
    scrollTab('current', 0);
  },
};
