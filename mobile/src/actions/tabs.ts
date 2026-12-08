// Handlers of the tabs workstream: the six tab panes, the reels viewer and the revisions / coverage / allTools / current-filter sheets.
// OWNED BY THE TABS WORKSTREAM. One entry per data-act verb whose owner in actions.map.json is
// "tabs", named exactly like the verb and ported from the handler source the map points to.
//
// Not ported (owner decision 2026-11-21: unreferenced, unreachable from any UI, counted as dead code):
// caDate (L7597), caDay (L7018), caTopic (L7018), fcNav (L7006), toolGroup (L7009). `flip` is in that
// list but initDeck calls A.flip() on a tap (L6454), so it is ported for the deck.
// learnF (L6964) only re-styles `.l-chips`, which the final Learn tab does not render (dead code): it
// keeps S.learnF and nothing else.
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { FLASH, REELS, REVISIONS, SUBJ } from '../data';
import { closeSheet, openSheet, push, toast } from '../navigation/nav';
import { deckCtl, heroCtl } from '../screens/tabs/home/heroCtl';
import { animateHome } from '../screens/tabs/home/homeAnim';
import { generateQuizAIAPI } from '../services/api';
import { getLiveFlashDeck, getLiveReelMeta, getLiveReels, setLiveFlashDeck } from '../services/bootstrap';
import { calculateStorageLimit, CREDIT_COSTS, deductCredit, refundCredit } from '../services/credits';
import { db } from '../services/firebase';
import { fetchFlashcards, recordFlashcardReview, saveUserFlashcard, type FlashcardProgressRecord, type FlashcardRating, type LiveFlashItem } from '../services/flashcards';
import { mapBackendQuizToStore, setActiveQuizQuestions } from '../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../services/session';
import { scrollTab } from '../shell/tabScroll';
import { getS, setS } from '../store';
import type { CrossFns, HandlerMap, ShellHooks } from './types';
// Used at call time only (never while this module loads): the registry imports this file.
import { act, fns as crossFns } from './index';

const getActiveDeck = () => (isLiveSession() && !isDemoHarnessMode() ? getLiveFlashDeck() : FLASH);
const getActiveReels = () => (isLiveSession() && !isDemoHarnessMode() ? getLiveReels() : REELS);
const fcSessionProgress = new Map<string, FlashcardProgressRecord>();

// ---------------------------------------------------------------- Home


/** renderHome(); initHero(); animateHome() — the Home pane is rebuilt (L7012, L7013). */
function rerenderHome(): void {
  setS(s => ({ homeGen: s.homeGen + 1, fcFlip: false }));
  animateHome();
}

/** setFc(i) L6158-L6164 */
function setFc(i: number): void {
  const deck = getActiveDeck();
  if (!deck.length) {
    setS({ fc: 0, fcFlip: false });
    return;
  }
  const len = deck.length;
  setS({ fc: ((i % len) + len) % len, fcFlip: false });
}

function runLiveAiQuiz(opts: {
  uid: string;
  topic: string;
  title: string;
  fallbackSubject: string;
  creditReason: string;
  failReason: string;
  numQuestions: number;
  loadingMsg: string;
}): void {
  toast(opts.loadingMsg, 'test');
  let charged = false;
  deductCredit(opts.uid, CREDIT_COSTS.prelimsAi, opts.creditReason)
    .then(() => {
      charged = true;
      return generateQuizAIAPI({ topic: opts.topic, numQuestions: opts.numQuestions });
    })
    .then(res => {
      const qs = mapBackendQuizToStore(res.results, opts.fallbackSubject);
      if (qs.length === 0) throw new Error('Could not generate questions.');
      setActiveQuizQuestions(qs, { source: 'ai', title: opts.title });
      setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
      push('quiz');
    })
    .catch(err => {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else {
        if (charged) {
          refundCredit(opts.uid, CREDIT_COSTS.prelimsAi, opts.failReason).catch(() => { });
        }
        toast(toFriendlyError(err), 'x');
      }
    });
}

// ---------------------------------------------------------------- Reels viewer (L6367-L6396)

let reelTm: ReturnType<typeof setTimeout> | undefined;
let reelRaf: ReturnType<typeof requestAnimationFrame> | undefined;

/** reelPaint() L6374-L6386: marks the reel seen and arms the 4.5 s auto-advance. */
function reelPaint(i: number, j: number): void {
  const live = isLiveSession() && !isDemoHarnessMode();
  const list = getActiveReels();
  const r = list[i] || list[0];
  setS(s => ({ reel: { on: s.reel.on, i, j }, reelSeen: r ? new Set(s.reelSeen).add(r.id) : s.reelSeen }));
  clearTimeout(reelTm);
  if (!list.length) return;
  const meta = r ? getLiveReelMeta(r.id) : undefined;
  if (live && (meta?.playbackId || meta?.videoUrl)) return;
  reelTm = setTimeout(() => reelStep(1), 4500);
}

/** reelOpen(i) L6368-L6373 */
function reelOpen(i: number): void {
  if (getS().sheet.on) closeSheet();
  reelPaint(i, 0);
  if (reelRaf !== undefined) cancelAnimationFrame(reelRaf);
  reelRaf = requestAnimationFrame(() => {
    reelRaf = undefined;
    setS(s => ({ reel: { ...s.reel, on: true } }));
  });
}

/** reelStep(d) L6387-L6392 */
function reelStep(d: number): void {
  const list = getActiveReels();
  let { i, j } = getS().reel;
  const r = list[i] || list[0];
  j += d;
  if (j < 0) {
    if (i > 0) {
      i--;
      j = (list[i]?.slides.length || 1) - 1;
    } else j = 0;
  } else if (j >= (r?.slides.length || 1)) {
    if (i < list.length - 1) {
      i++;
      j = 0;
    } else {
      reelClose();
      return;
    }
  }
  reelPaint(i, j);
}

/** reelClose() L6393-L6396. The viewer empties itself 300 ms later (ReelViewerOverlay). */
function reelClose(): void {
  clearTimeout(reelTm);
  if (reelRaf !== undefined) {
    cancelAnimationFrame(reelRaf);
    reelRaf = undefined;
  }
  setS(s => (s.reel.on ? { reel: { ...s.reel, on: false } } : {}));
}

// ---------------------------------------------------------------- handlers

export const handlers: HandlerMap = {
  // Home: flashcards (L7005-L7008)
  flip: () => {
    const live = isLiveSession() && !isDemoHarnessMode();
    if (live && getActiveDeck().length === 0) {
      setS({ fcFlip: false });
      return;
    }
    setS(s => ({ fcFlip: !s.fcFlip }));
  },
  fcLang: l => {
    setS({ fcLang: l, fc: 0, fcFlip: false });
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      fetchFlashcards(l === 'hi' ? 'Hindi' : 'English', 30, uid)
        .then(cards => {
          setLiveFlashDeck(cards);
        })
        .catch(() => { });
    }
  },
  fcRate: r => {
    const live = isLiveSession() && !isDemoHarnessMode();
    const uid = getCurrentUid();
    const deck = getActiveDeck();
    if (!deck.length) {
      setS({ fcFlip: false });
      return;
    }
    const cur = deck[getS().fc % deck.length] as LiveFlashItem | undefined;
    const rating: FlashcardRating =
      r === 'hard' ? 'hard' : r === 'easy' ? 'easy' : r === 'got' || r === 'good' ? 'good' : 'again';
    const isPositive = rating !== 'again';
    if (live && uid && cur) {
      const cardId = cur.id ? String(cur.id) : '';
      if (cardId) {
        const key = `${uid}:${cardId}`;
        const prev = fcSessionProgress.get(key);
        recordFlashcardReview(uid, cardId, rating, prev)
          .then(next => {
            fcSessionProgress.set(key, next);
            toast(
              isPositive
                ? `Nice — next review in ${next.intervalDays} day${next.intervalDays === 1 ? '' : 's'}`
                : 'We’ll show this again tomorrow',
              isPositive ? 'check' : 'refresh',
            );
          })
          .catch(() => {
            toast(isPositive ? 'Review recorded' : 'We’ll show this again tomorrow', isPositive ? 'check' : 'refresh');
          });
      } else {
        toast(isPositive ? 'Review recorded' : 'We’ll show this again tomorrow', isPositive ? 'check' : 'refresh');
      }
    } else {
      toast(isPositive ? 'Nice — next review in 6 days' : 'We’ll show this again tomorrow', isPositive ? 'check' : 'refresh');
    }
    setFc(getS().fc + 1);
  },
  // Home: announcements (L7004)
  heroGo: i => heroCtl.go?.(Number(i)),
  // Home: revisions and tools (L7010-L7013)
  allTools: () => openSheet('allTools', { tall: true }),
  revisions: () => openSheet('revisions'),
  revDo: id => {
    if (id !== undefined) {
      setS(s => ({ revDone: new Set(s.revDone).add(id) }));
      const uid = getCurrentUid();
      if (isLiveSession() && !isDemoHarnessMode() && uid) {
        setDoc(doc(db, 'users', uid, 'revisions', id), { done: true, updatedAt: serverTimestamp() }, { merge: true }).catch(() => { });
      }
    }
    openSheet('revisions');
    toast('Revised · next review scheduled', 'check');
    rerenderHome();
  },
  revAll: () => {
    if (isLiveSession() && !isDemoHarnessMode()) {
      const deck = getActiveDeck();
      closeSheet();
      if (deck.length > 0) {
        setTimeout(() => deckCtl.scrollToFcs?.(), 200);
        toast('Opened your flashcard deck', 'layers');
      } else {
        toast('No due revisions right now', 'check');
      }
      return;
    }
    setS(s => {
      const d = new Set(s.revDone);
      REVISIONS.forEach(r => d.add(r.id));
      return { revDone: d };
    });
    closeSheet();
    rerenderHome();
    setTimeout(() => deckCtl.scrollToFcs?.(), 200);
    toast('3 revisions added to your flashcards', 'layers');
  },
  // Reels viewer (L6965-L6970)
  reel: i => reelOpen(Number(i)),
  reelStep: d => reelStep(Number(d)),
  reelJump: () => {
    const list = getActiveReels();
    const { i } = getS().reel;
    reelPaint(Math.min(i + 1, Math.max(0, list.length - 1)), 0);
  },
  reelClose: () => reelClose(),
  reelSave: () => {
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      toast('Saved to your flashcards');
      return;
    }
    const list = getActiveReels();
    const { i, j } = getS().reel;
    const r = list[i] || list[0] || REELS[0];
    const sl = r.slides[j] || r.slides[0];
    saveUserFlashcard(uid, {
      topic: SUBJ[r.s as keyof typeof SUBJ]?.n || r.s,
      frontText: sl[0],
      backText: sl[1],
    })
      .then(() => toast('Saved to your flashcards', 'layers'))
      .catch(err => toast(toFriendlyError(err), 'x'));
  },
  reelAsk: () => {
    reelClose();
    // A.mentor exists (L7015, study area)
    setTimeout(() => act('mentor'), 320);
  },
  // Learn (L6964, L8363-L8365)
  learnF: k => setS({ learnF: k }),
  lxScanNote: () => {
    const me = getS().me;
    const limit = calculateStorageLimit({
      tier: me.rawTier || me.plan,
      hasCloudNotes: me.vault,
      storageLimitBytes: me.storageLimitBytes,
    });
    if (isLiveSession() && !isDemoHarnessMode() && !me.isUnlimitedStorage && limit <= 0) {
      act('upPick', 'cam');
      return;
    }
    push('upload');
    act('upPick', 'cam');
  },
  lxUp: k => {
    const me = getS().me;
    const limit = calculateStorageLimit({
      tier: me.rawTier || me.plan,
      hasCloudNotes: me.vault,
      storageLimitBytes: me.storageLimitBytes,
    });
    if (isLiveSession() && !isDemoHarnessMode() && !me.isUnlimitedStorage && limit <= 0) {
      act('upPick', k);
      return;
    }
    push('upload');
    act('upPick', k);
  },
  lxPyq: () => {
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      crossFns.startQuiz?.(true);
      toast('5 PYQs from Laxmikanth Ch. 7', 'test');
      return;
    }
    runLiveAiQuiz({
      uid,
      topic: 'Fundamental Rights Laxmikanth Chapter 7',
      title: 'Laxmikanth Ch. 7 · PYQs',
      fallbackSubject: 'Fundamental Rights',
      creditReason: 'Laxmikanth Ch. 7 PYQs',
      failReason: 'Laxmikanth PYQ quiz failed',
      numQuestions: 5,
      loadingMsg: 'Preparing 5 PYQs from Laxmikanth Ch. 7…',
    });
  },
  // Practice (L7019-L7020)
  pxGo: w => {
    setS({ px: w === 'mains' ? 'mains' : 'pre' });
    scrollTab('practice', 0);
  },
  /** engN: (x, el) => the clicked chip becomes the only .on chip of its row. `el.select()` is given by the Practice tab. */
  engN: (_x, el) => {
    (el as { select?: () => void } | undefined)?.select?.();
  },
  // Current (L7593-L7598)
  caSrc: s => setS(st => ({ ca: { ...st.ca, src: s ?? '' } })),
  caGs: g => {
    setS(st => ({ ca: { ...st.ca, gs: g ?? '' } }));
    closeSheet();
  },
  caFilter: () => openSheet('currentFilter'),
  caReset: () => setS(st => ({ ca: { ...st.ca, src: 'All', gs: 'All' } })),
};

/** Calls the shell functions make into this area (see ShellHooks in ./types). */
export const hooks: ShellHooks = {
  // setTab L6007-L6008: animateHome(); pxSpy() is an empty function (L6353)
  onTab: tab => {
    if (tab === 'home') animateHome();
  },
};

/** Functions of this area that base or another area calls directly (see CrossFns in ./types). */
export const fns: Partial<CrossFns> = {};
