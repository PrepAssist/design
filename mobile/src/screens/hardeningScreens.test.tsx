import React from 'react';
import ReactTestRenderer, { act as rendererAct } from 'react-test-renderer';
import { act as dispatch } from '../actions';
import { __resetNavTimers, closeAllPages, go, openSheet, push, setPlanTheme } from '../navigation/nav';
import { AppSizeContext } from '../shell/AppSize';
import { PageLayer } from '../shell/PageLayer';
import { SheetHost } from '../shell/SheetHost';
import { getS, resetStore, setS } from '../store';
import LearnTab from './tabs/LearnTab';
import ProfileTab from './tabs/ProfileTab';
import AccountScreen from './account/AccountScreen';
import WalletScreen from './account/WalletScreen';
import PaymentsScreen from './account/PaymentsScreen';
import UpgradeScreen from './account/UpgradeScreen';
import SubscriptionSheet from '../sheets/account/SubscriptionSheet';
import CreditsSheet from '../sheets/account/CreditsSheet';
import NoteNewSheet from '../sheets/library/NoteNewSheet';
import NoteUpdatesSheet from '../sheets/library/NoteUpdatesSheet';
import { NoteCard } from './library/tracker/NoteCard';
import TestquizScreen from './practice/TestquizScreen';
import ArticleScreen from './study/ArticleScreen';
import CourseScreen from './study/CourseScreen';
import CoursesScreen from './study/CoursesScreen';
import * as bootstrapMod from '../services/bootstrap';
import * as sessionMod from '../services/session';
import * as studyHelpersMod from '../services/studyHelpers';
import { ARTICLES, XSC } from '../data';
import { Icon } from '../components';
import { NowCard } from './tabs/home/HomeParts';

jest.useFakeTimers();

let mountedList: ReactTestRenderer.ReactTestRenderer[] = [];

function mount(node: React.ReactElement): ReactTestRenderer.ReactTestRenderer {
  let r!: ReactTestRenderer.ReactTestRenderer;
  rendererAct(() => {
    r = ReactTestRenderer.create(<AppSizeContext.Provider value={{ w: 412, h: 915 }}>{node}</AppSizeContext.Provider>);
  });
  mountedList.push(r);
  return r;
}

const flatTexts = (r: ReactTestRenderer.ReactTestRenderer): string =>
  r.root
    .findAll(n => (n.type as unknown) === 'Text')
    .map(n => n.children.filter(c => typeof c === 'string').join(''))
    .join('|');

describe('M1/M2 UI & render regression suite', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    __resetNavTimers();
    closeAllPages(true);
    resetStore();
    sessionMod.setDemoHarnessOverride(null);
    sessionMod.setSessionUid(null);
    go('app');
  });

  afterEach(() => {
    while (mountedList.length > 0) {
      const inst = mountedList.pop();
      rendererAct(() => {
        inst?.unmount();
      });
    }
    sessionMod.setDemoHarnessOverride(null);
    sessionMod.setSessionUid(null);
    closeAllPages(true);
  });

  test('LearnTab, XrayScreen, XrayhomeScreen, and XrayInsightSheet render safely with empty XSC or malformed ins/ca', () => {
    setS({ XSC: [] });
    const rLearn = mount(<LearnTab />);
    expect(flatTexts(rLearn)).toContain('Learning Hub');

    const malformedScan = {
      ...XSC[0],
      id: 'mal-1',
      s: 'UnknownSubj',
      by: [],
      ins: [
        {
          ...XSC[0].ins[0],
          ca: [['20 Oct', 'UnknownSource', 'CA summary']],
        },
      ],
    };
    rendererAct(() => {
      setS({
        XSC: [malformedScan],
        x4: { ...getS().x4, scan: 'mal-1', cur: 0, tab: 3 },
      });
    });

    const rShell = mount(
      <>
        <PageLayer />
        <SheetHost />
      </>,
    );
    rendererAct(() => {
      push('xrayhome');
      jest.advanceTimersByTime(100);
    });
    expect(flatTexts(rShell)).toContain('Read like the');

    rendererAct(() => {
      push('xray', 'mal-1');
      openSheet('xrayInsight', { tall: true });
      jest.advanceTimersByTime(100);
    });
    rendererAct(() => {
      dispatch('x4Tab', '3');
      jest.advanceTimersByTime(100);
    });
    expect(flatTexts(rShell)).toContain('CA summary');

    // Empty ins array on active scan also renders safely without crashing
    rendererAct(() => {
      setS({
        XSC: [{ ...malformedScan, ins: [] }],
      });
      jest.advanceTimersByTime(100);
    });
    expect(flatTexts(rShell)).toContain('No insight details available for this scan yet.');
  });

  test('CourseScreen fetches progress once per live course ID (no infinite loop via c?.id)', async () => {
    sessionMod.setDemoHarnessOverride(false);
    sessionMod.setSessionUid('u-live-1');
    jest.spyOn(bootstrapMod, 'getLiveCourses').mockReturnValue([
      { id: 'live-c1', title: 'Live Polity Course', subject: 'polity', progress: 25 },
    ]);
    const fetchSpy = jest.spyOn(studyHelpersMod, 'fetchCourseProgress').mockResolvedValue({
      completedLectures: [1, 2],
      currentLecture: 3,
      positionSec: 120,
      durationSec: 2950,
    });

    const CScreen = CourseScreen.Screen;
    const r = mount(<CScreen arg="live-c1" entryKey={1} />);
    await rendererAct(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(flatTexts(r)).toContain('25% complete');
  });

  test('CoursesScreen chip filtering filters rows by GS paper and CSAT', () => {
    const CS = CoursesScreen.Screen;
    const r = mount(<CS arg={undefined} entryKey={1} />);
    expect(flatTexts(r)).toContain('Indian Polity: Foundations');
    expect(flatTexts(r)).toContain('CSAT: Reasoning & Comprehension');

    const csatChip = r.root.findByProps({ testID: 'courses.chip.5' });
    rendererAct(() => {
      csatChip.props.onPress();
    });
    const filtered = flatTexts(r);
    expect(filtered).toContain('CSAT: Reasoning & Comprehension');
    expect(filtered).not.toContain('Indian Polity: Foundations');

    const allChip = r.root.findByProps({ testID: 'courses.chip.0' });
    rendererAct(() => {
      allChip.props.onPress();
    });
    expect(flatTexts(r)).toContain('Indian Polity: Foundations');
  });

  test('TestquizScreen renders 0% safely when x.q === 0 (no NaN/Infinity)', () => {
    setS(s => ({
      tq: {
        ...s.tq,
        tab: 'lib',
        lib: [{ t: 'Empty Series', q: 0, best: 0, att: 0, d: 'Today', lang: 'English' }],
      },
    }));
    const TQ = TestquizScreen.Screen;
    const r = mount(<TQ arg={undefined} entryKey={1} />);
    const txt = flatTexts(r);
    expect(txt).toContain('0%');
    expect(txt).not.toContain('NaN');
    expect(txt).not.toContain('Infinity');
  });

  test('NoteNewSheet hides completed card while N.busy and displays N.pages when extracted', () => {
    setS({
      nn: { mode: 'pdf', k: 'polity', t: '', b: '', g: '', img: 0, file: 'BigDoc.pdf', busy: true, prog: 45, status: 'Parsing pages…' },
    });
    const r = mount(<NoteNewSheet arg={undefined} />);
    const txtBusy = flatTexts(r);
    expect(txtBusy).toContain('Extracting text… 45%');
    expect(txtBusy).toContain('Parsing pages…');
    expect(txtBusy).not.toContain('12 pages · text extracted');

    rendererAct(() => {
      setS({
        nn: { mode: 'pdf', k: 'polity', t: 'Doc', b: 'Body', g: '', img: 0, file: 'BigDoc.pdf', busy: false, pages: 7 },
      });
    });
    expect(flatTexts(r)).toContain('7 pages · text extracted');
  });

  test('NoteCard and NoteUpdatesSheet tolerate missing ups/src/CSS var colors', () => {
    const brokenNote = {
      id: 'n-broken',
      s: 'polity',
      t: 'Broken Card',
      p: 'Body',
      d: 'Today',
      ts: 1,
      star: false,
      ups: undefined as unknown as [],
      tags: [],
      merged: null,
    };
    const rCard = mount(<NoteCard n={brokenNote} />);
    expect(flatTexts(rCard)).toContain('Broken Card');

    setS({
      NT: {
        polity: [
          {
            ...brokenNote,
            ups: [
              {
                src: { s: 'PIB', f: 'Release', tag: 'Gov', ic: 'globe', c: 'var(--brand)' },
                d: 'Today',
                h: '<p>Update body</p>',
              },
            ],
          },
        ],
      },
    });
    const rUps = mount(<NoteUpdatesSheet arg="n-broken" />);
    expect(flatTexts(rUps)).toContain('Update body');
  });

  test('Account, Wallet, Payments, Upgrade, ProfileTab, and SubscriptionSheet tolerate unknown plan, NaN credits & empty name', () => {
    setS(s => ({
      user: { ...s.user, name: '' },
      me: { ...s.me, plan: 'enterprise' as unknown as 'free', credits: Number.NaN },
    }));
    const Acc = AccountScreen.Screen;
    const Wal = WalletScreen.Screen;
    const Pay = PaymentsScreen.Screen;
    const Upg = UpgradeScreen.Screen;

    expect(flatTexts(mount(<Acc arg={undefined} entryKey={1} />))).toContain('Aspirant identity card');
    const walletText = flatTexts(mount(<Wal arg={undefined} entryKey={1} />));
    expect(walletText).toContain('credits available');
    expect(walletText).not.toContain('NaN');
    expect(flatTexts(mount(<Pay arg={undefined} entryKey={1} />))).toContain('Free');
    expect(flatTexts(mount(<Upg arg={undefined} entryKey={1} />))).toContain('You’re on Free');
    const profileText = flatTexts(mount(<ProfileTab />));
    expect(profileText).toContain('AI credits');
    expect(profileText).not.toContain('NaN');
    expect(flatTexts(mount(<SubscriptionSheet />))).toContain('Current plan');
  });

  test('CreditsSheet live button navigates to upgrade/topup while NoteNewSheet disables mode pills when busy', () => {
    sessionMod.setDemoHarnessOverride(false);
    sessionMod.setSessionUid('u-live-1');
    setS(s => ({ me: { ...s.me, credits: 25, plan: 'pro' } }));
    const rCredits = mount(<CreditsSheet />);
    const moreBtn = rCredits.root.findByProps({ testID: 'sheet.credits.more' });
    rendererAct(() => {
      moreBtn.props.onPress();
    });
    expect(getS().stack[getS().stack.length - 1]).toMatchObject({ id: 'upgrade', arg: 'topup' });

    setS({
      nn: { mode: 'pdf', k: 'polity', t: '', b: '', g: '', img: 0, file: '', busy: true, prog: 18 },
    });
    const rNoteNew = mount(<NoteNewSheet arg={undefined} />);
    expect(rNoteNew.root.findByProps({ testID: 'noteNew.mode.type' }).props.disabled).toBe(true);
    expect(rNoteNew.root.findByProps({ testID: 'noteNew.subj.polity' }).props.disabled).toBe(true);
  });

  test('ArticleScreen bookmark uses active planTheme brand color', () => {
    const firstId = ARTICLES[0].id;
    setPlanTheme('ultimate');
    setS({ saved: new Set([firstId]) });
    const Art = ArticleScreen.Screen;
    const r = mount(<Art arg={firstId} entryKey={1} />);
    const saveBtn = r.root.findByProps({ testID: 'article.save' });
    const icon = saveBtn.findByType(Icon);
    expect(icon.props.color).toBe('#B8861B');
  });

  test('NowCard 65% bar animates to 65% when mounted after homeAnim already incremented', () => {
    const Reanimated = require('react-native-reanimated') as { withTiming: jest.Mock };
    const spy = jest.spyOn(Reanimated, 'withTiming');
    setS({ homeAnim: 1 });
    mount(<NowCard />);
    expect(spy.mock.calls.some(args => args[0] === 65)).toBe(false);
    rendererAct(() => {
      jest.advanceTimersByTime(60);
    });
    expect(spy.mock.calls.some(args => args[0] === 65)).toBe(true);
    spy.mockRestore();
  });
});
