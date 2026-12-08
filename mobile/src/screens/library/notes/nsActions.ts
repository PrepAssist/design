// Source: PrepAssist.html L8006, L8045-L8065 (A.nrJump, A.nrSave, A.nrDl, A.nrTest, A.nrNext)
// Source: PrepAssist.html L7997 (A.nsSubj), L8192 (A.nsSplit), L8330 (A.nhTab, A.nhS), L8270 (A.lxScanNote)
import { doc, setDoc } from 'firebase/firestore';
import type { HandlerMap } from '../../../actions/types';
import { NOTESYS } from '../../../data';
import { back, openSheet, push, toast } from '../../../navigation/nav';
import { generateQuizAIAPI } from '../../../services/api';
import { getLiveNotesSystem } from '../../../services/bootstrap';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { db } from '../../../services/firebase';
import { generateNotePdf } from '../../../services/generate-pdf';
import { mapBackendQuizToStore, setActiveQuizQuestions } from '../../../services/quizHelpers';
import { showDownloadNotification } from '../../../services/pushNotifications';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { openPdfNative } from '../../../services/shareIntent';
import { adminNoteToReaderView } from '../../../services/studyHelpers';
import { getS, setS } from '../../../store';

export interface NsBusyState {
  downloadingPdfId: string | null;
  generatingQuizId: string | null;
}

let nsBusyState: NsBusyState = {
  downloadingPdfId: null,
  generatingQuizId: null,
};
const nsBusyListeners = new Set<(state: NsBusyState) => void>();

function setNsBusy(patch: Partial<NsBusyState>): void {
  nsBusyState = { ...nsBusyState, ...patch };
  nsBusyListeners.forEach(fn => {
    try {
      fn(nsBusyState);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getNsBusyState(): NsBusyState {
  return nsBusyState;
}

export function subscribeNsBusyState(listener: (state: NsBusyState) => void): () => void {
  nsBusyListeners.add(listener);
  return () => {
    nsBusyListeners.delete(listener);
  };
}

export const nsHandlers: HandlerMap = {
  nsSubj: s => {
    if (s !== undefined) setS(st => ({ nsys: { ...st.nsys, subj: s } }));
  },
  nsSplit: () => {
    openSheet('trackerSplitPdf');
  },
  nrJump: () => {
    // Handled by reader scroller
  },
  nrSave: id => {
    if (!id) return;
    const has = getS().nsSaved.has(id);
    setS(s => {
      const nsSaved = new Set(s.nsSaved);
      if (has) nsSaved.delete(id);
      else nsSaved.add(id);
      return { nsSaved };
    });
    toast(has ? 'Removed from saved' : 'Saved to your library', 'bookmark');
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      setDoc(doc(db, 'users', uid), { nsSavedIds: [...getS().nsSaved] }, { merge: true }).catch(() => {});
    }
  },
  nrDl: id => {
    const live = isLiveSession() && !isDemoHarnessMode();
    if (!live) {
      const staticItem = NOTESYS.find(x => x.id === id);
      toast((staticItem ? staticItem.t : 'Note') + '.pdf saved to Downloads', 'download');
      return;
    }
    const liveNote = id ? getLiveNotesSystem().find(x => x.id === id) : undefined;
    if (!liveNote) {
      toast('Compendium unavailable. Refresh and try again.', 'x');
      return;
    }
    if (nsBusyState.downloadingPdfId) return;
    setNsBusy({ downloadingPdfId: liveNote.id });
    toast('Generating branded PDF…', null);
    generateNotePdf(liveNote)
      .then(filePath => {
        if (filePath) {
          openPdfNative(filePath, liveNote.title).catch(() => {});
          showDownloadNotification('📄 PDF Download Complete', `${liveNote.title} saved to Downloads folder.`).catch(() => {});
          toast(`${liveNote.title}.pdf ready`, 'download');
        } else {
          toast('Could not generate PDF. Please try again.', 'x');
        }
      })
      .catch(err => toast(toFriendlyError(err), 'x'))
      .finally(() => {
        setNsBusy({ downloadingPdfId: null });
      });
  },
  nrTest: () => {
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      push('quiz');
      toast('5 MCQs from this compendium', 'test');
      return;
    }
    const stack = getS().stack;
    const top = stack[stack.length - 1];
    const noteId = top?.arg || '';
    const liveRaw = noteId ? getLiveNotesSystem().find(x => x.id === noteId) : undefined;
    if (!liveRaw) {
      toast('Compendium unavailable. Refresh and try again.', 'x');
      return;
    }
    if (nsBusyState.generatingQuizId) return;
    const item = adminNoteToReaderView(liveRaw);
    setNsBusy({ generatingQuizId: liveRaw.id });
    toast(`Generating 5 MCQs for ${item.t}…`, 'test');
    let charged = false;
    deductCredit(uid, CREDIT_COSTS.prelimsAi, `Compendium Quiz · ${item.t}`)
      .then(() => {
        charged = true;
        return generateQuizAIAPI({
          topic: `${item.subj}: ${item.t}`,
          numQuestions: 5,
          language: getS().lang === 'hi' ? 'Hindi' : 'English',
        });
      })
      .then(res => {
        const qs = mapBackendQuizToStore(res.results, item.t);
        if (qs.length === 0) throw new Error('Could not generate questions.');
        setActiveQuizQuestions(qs, { source: 'note', title: item.t });
        setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
        push('quiz');
      })
      .catch(err => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else {
          if (charged) {
            refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Compendium quiz failed').catch(() => {});
          }
          toast(toFriendlyError(err), 'x');
        }
      })
      .finally(() => {
        setNsBusy({ generatingQuizId: null });
      });
  },
  nrNext: id => {
    back();
    if (id) setTimeout(() => push('note2', id), 260);
  },
  nhTab: t => {
    if (t) setS(st => ({ nh: { ...st.nh, tab: t as 'mine' | 'fac' } }));
  },
  nhS: s => {
    if (s) setS(st => ({ nh: { ...st.nh, s } }));
  },
};
