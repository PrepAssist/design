// Source: PrepAssist.html L6846-L6861 (openMentor), L6867 (mentorSend), L6868-L6881 (mentorAsk), L7015-L7016 (A.mentor, A.mentorAsk, A.ctxToggle)
// The mentor's behaviour. The HTML builds #mnBody once per openMentor and then appends to it; here
// that body is S.mnView (one per opening, tagged with the sheet's open counter `n`), so the sheet
// component only draws it. The random reply delay (900-1400 ms) is kept.
import { openSheet, toast } from '../../../navigation/nav';
import { getS, setS } from '../../../store';
import { mentorAgentAPI } from '../../../services/api';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { markdownToMentorHtml } from '../../../services/studyHelpers';
import { saveMentorChatEntry } from '../../../services/sync';
import { ctx, reply } from './mentorLogic';
import type { MentorCtx, MentorState } from './mentorLogic';

/** One entry of S.mlog: the HTML stores the u + a markup (L6877); this keeps the same parts. */
export interface MlogEntry {
  q: string;
  /** The `.who` text after "PrepAssist" (' · using …'), frozen at answer time like the HTML string. */
  using: string;
  /** reply(q) markup. */
  html: string;
}

export type MnItem =
  | { k: 'u'; q: string }
  | { k: 'typing'; id: number }
  | { k: 'a'; using: string; html: string; fresh: boolean };

/** The DOM of one opened mentor sheet. */
export interface MnView {
  /** S.sheet.n of the openSheet() that built it (a new opening is a new #mnBody). */
  n: number;
  /** .mn-intro shown (mlog was empty at open time and nothing was asked yet). */
  intro: boolean;
  /** .mn-chips row (rendered only when the sheet opened with a non-empty log, L6853). */
  chips: boolean;
  items: MnItem[];
  /** Scroll request: 'end' = scrollTop = scrollHeight; 'lastU' = smooth to the last .msg-u minus 12. */
  scroll: { kind: 'end' | 'lastU'; seq: number };
}

const state = (): MentorState => {
  const s = getS();
  return { stack: s.stack, tab: s.tab, quiz: s.quiz as MentorState['quiz'], mctx: s.mctx as MentorCtx | undefined };
};

let typingSeq = 0;

/** `$('#mnBody')`: the mentor body exists while the sheet's content is the mentor of this view. */
function liveView(): MnView | null {
  const s = getS();
  const v = s.mnView as MnView | null;
  return v && s.sheet.key === 'mentor' && s.sheet.n === v.n ? v : null;
}

/** openMentor(prefill) L6846-L6861 */
let prefillTimer: ReturnType<typeof setTimeout> | undefined;

export function openMentor(prefill?: string): void {
  if (prefillTimer) {
    clearTimeout(prefillTimer);
    prefillTimer = undefined;
  }
  const curS = getS();
  const top = curS.stack[curS.stack.length - 1];
  const existingCtx = curS.mctx as MentorCtx | undefined;
  const preserveXray = top?.id === 'xray' && existingCtx?.k === 'xray';
  if (!preserveXray) {
    const c = ctx(state());
    setS({ mctx: c });
  }
  openSheet('mentor', { tall: true });
  const s = getS();
  const log = s.mlog as MlogEntry[];
  const items: MnItem[] = log.flatMap(m => [
    { k: 'u' as const, q: m.q },
    { k: 'a' as const, using: m.using, html: m.html, fresh: false },
  ]);
  setS({ mnView: { n: s.sheet.n, intro: !log.length, chips: log.length > 0, items, scroll: { kind: 'end', seq: 1 } }, mnIn: '' });
  if (prefill) {
    prefillTimer = setTimeout(() => {
      prefillTimer = undefined;
      if (getS().sheet.key === 'mentor' && getS().sheet.on) {
        mentorAsk(prefill);
      }
    }, 350);
  }
}

const update = (n: number, f: (v: MnView) => MnView): void =>
  setS(s => {
    const v = s.mnView as MnView | null;
    return v && v.n === n ? { mnView: f(v) } : {};
  });

const LOW_CREDITS_INLINE_HTML =
  '<h5>Insufficient AI Credits</h5><p>Your AI credit balance is too low to generate a Mentor reply. Top up credits or upgrade your plan to continue.</p><div class="acts"><button class="chip" data-act="push:upgrade:topup">Get AI credits</button></div>';

function isInsufficientCreditsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('INSUFFICIENT_CREDITS') || /\b402\b/.test(msg) || /insufficient.*credit/i.test(msg);
}

function removeTypingItem(items: MnItem[], id: number): MnItem[] {
  const exactIdx = items.findIndex(it => it.k === 'typing' && it.id === id);
  const k = exactIdx >= 0 ? exactIdx : items.findIndex(it => it.k === 'typing');
  return k < 0 ? [...items] : [...items.slice(0, k), ...items.slice(k + 1)];
}

/** mentorAsk(q) L6868-L6881 */
export async function mentorAsk(q: string): Promise<void> {
  const v = liveView();
  if (!v) return openMentor(q);
  const n = v.n;
  const id = ++typingSeq;
  const empty = !(getS().mlog as MlogEntry[]).length;
  update(n, x => ({
    ...x,
    intro: empty ? false : x.intro,
    items: [...(empty ? [] : x.items), { k: 'u', q }, { k: 'typing', id }],
    scroll: { kind: 'end', seq: x.scroll.seq + 1 },
  }));

  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    await new Promise<void>(r => setTimeout(r, 900 + Math.random() * 500));
    const s = getS();
    const c = s.mctx as MentorCtx | undefined;
    const using = s.ctxOn && c ? ' · using ' + c.label.split(' · ')[0].toLowerCase() : '';
    const html = reply(q, state());
    update(n, x => {
      // `$('#typing').remove()`: the first typing indicator in the body
      const items = removeTypingItem(x.items, id);
      items.push({ k: 'a', using, html, fresh: true });
      return { ...x, items, scroll: { kind: 'lastU', seq: x.scroll.seq + 1 } };
    });
    setS(st => ({ mlog: [...(st.mlog as MlogEntry[]), { q, using, html }] }));
    return;
  }

  const s = getS();
  const c = s.mctx as MentorCtx | undefined;
  const using = s.ctxOn && c ? ' · using ' + c.label.split(' · ')[0].toLowerCase() : '';

  try {
    await deductCredit(uid, CREDIT_COSTS.mentor, `AI Mentor · ${q.slice(0, 24)}`);
  } catch (err) {
    if (isInsufficientCreditsError(err)) {
      update(n, x => {
        const items = removeTypingItem(x.items, id);
        items.push({ k: 'a', using: '', html: LOW_CREDITS_INLINE_HTML, fresh: true });
        return { ...x, items, scroll: { kind: 'lastU', seq: x.scroll.seq + 1 } };
      });
      toast('Insufficient AI credits. Please top up or upgrade.', 'x');
      openSheet('lowCredits');
    } else {
      update(n, x => ({
        ...x,
        items: removeTypingItem(x.items, id),
      }));
      toast(toFriendlyError(err), 'x');
    }
    return;
  }

  try {
    const prevLog = (s.mlog as MlogEntry[]).slice(-6);
    const messages: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const entry of prevLog) {
      messages.push({ role: 'user', parts: [{ text: entry.q }] });
      messages.push({ role: 'model', parts: [{ text: entry.html.replace(/<[^>]+>/g, ' ').trim() }] });
    }
    const ctxPrefix = s.ctxOn && c ? `[Context: ${c.label}${c.detail ? ` — ${c.detail}` : ''}]\n` : '';
    messages.push({ role: 'user', parts: [{ text: `${ctxPrefix}${q}` }] });

    const res = await mentorAgentAPI(messages);
    const html = markdownToMentorHtml(res.text, [
      { act: 'quiz', label: 'Practise MCQs' },
      { act: 'push:mindmap', label: 'Open Mindmap' },
    ]);
    update(n, x => {
      const items = removeTypingItem(x.items, id);
      items.push({ k: 'a', using, html, fresh: true });
      return { ...x, items, scroll: { kind: 'lastU', seq: x.scroll.seq + 1 } };
    });
    setS(st => ({ mlog: [...(st.mlog as MlogEntry[]), { q, using, html }] }));
    saveMentorChatEntry(uid, { q, using, html, createdAt: Date.now() }).catch(() => {});
  } catch (err) {
    if (isInsufficientCreditsError(err)) {
      await refundCredit(uid, CREDIT_COSTS.mentor, 'Insufficient AI credits').catch(() => {});
      update(n, x => {
        const items = removeTypingItem(x.items, id);
        items.push({ k: 'a', using: '', html: LOW_CREDITS_INLINE_HTML, fresh: true });
        return { ...x, items, scroll: { kind: 'lastU', seq: x.scroll.seq + 1 } };
      });
      toast('Insufficient AI credits. Please top up or upgrade.', 'x');
      openSheet('lowCredits');
      return;
    }
    await refundCredit(uid, CREDIT_COSTS.mentor, 'AI Mentor request failed').catch(() => {});
    const fallbackHtml = reply(q, state());
    const finalHtml = `${fallbackHtml}<p class="src">Cloud AI busy — answered from UPSC Knowledge Base (Credits refunded)</p>`;
    update(n, x => {
      const items = removeTypingItem(x.items, id);
      items.push({ k: 'a', using, html: finalHtml, fresh: true });
      return { ...x, items, scroll: { kind: 'lastU', seq: x.scroll.seq + 1 } };
    });
    setS(st => ({ mlog: [...(st.mlog as MlogEntry[]), { q, using, html: finalHtml }] }));
  }
}

/** A.mentorAsk (L7015): open the sheet first when the mentor body is not showing. */
export function mentorAskAct(q: string): void {
  if (!liveView() || !getS().sheet.on) openMentor(q);
  else mentorAsk(q).catch(() => undefined);
}

/** mentorSend() L6867 */
export function mentorSend(): void {
  const v = (getS().mnIn as string).trim();
  if (!v) return;
  if (isLiveSession() && !isDemoHarnessMode() && liveView()?.items.some(it => it.k === 'typing')) {
    toast('Mentor is still replying…', null);
    return;
  }
  setS({ mnIn: '' });
  mentorAsk(v).catch(() => undefined);
}

/** A.ctxToggle L7016 */
export function ctxToggle(): void {
  setS(s => ({ ctxOn: !s.ctxOn }));
  toast(getS().ctxOn ? 'Mentor will use what you’re looking at' : 'Context off — general answers', null);
}
