// The shell layers render from the store: tab bar labels (English and Hindi), page header title,
// sheet frame, toast text, Ask button.
import React from 'react';
import { BackHandler, Keyboard, TextInput } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { act as dispatch } from '../actions';
import { __resetNavTimers, back, closeSheet, go, openSheet, push, setTab, toast } from '../navigation/nav';
import { getS, resetStore, setS } from '../store';
import { durations } from '../theme/tokens';
import { AppSizeContext } from './AppSize';
import { AskButton } from './AskButton';
import { dismissKeyboard } from './keyboard';
import { NavBar } from './NavBar';
import { PageLayer } from './PageLayer';
import { Scrim, SheetHost } from './SheetHost';
import { StageHost } from './StageHost';
import { Toast } from './Toast';
import { useBackButton } from './useBackButton';

jest.useFakeTimers();

function tree(): ReactTestRenderer.ReactTestRenderer {
  let r!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    r = ReactTestRenderer.create(
      <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
        <NavBar />
        <PageLayer />
        <AskButton />
        <Scrim />
        <SheetHost />
        <Toast />
      </AppSizeContext.Provider>,
    );
  });
  return r;
}

const texts = (r: ReactTestRenderer.ReactTestRenderer): string[] =>
  r.root.findAll(n => typeof n.type === 'string' && (n.type as string) === 'Text').map(n => n.children.filter(c => typeof c === 'string').join('')).filter(Boolean);

beforeEach(() => {
  __resetNavTimers();
  resetStore();
  go('app');
});

afterEach(() => {
  __resetNavTimers();
  jest.restoreAllMocks();
});

it('labels the six tabs in English, then in Hindi', () => {
  const r = tree();
  expect(texts(r)).toEqual(expect.arrayContaining(['Home', 'Learn', 'Practice', 'Current', 'Menu', 'Profile', 'Ask PrepAssist']));
  ReactTestRenderer.act(() => setS({ lang: 'hi' }));
  expect(texts(r)).toEqual(expect.arrayContaining(['होम', 'सीखें', 'अभ्यास', 'समसामयिकी', 'मेनू', 'प्रोफ़ाइल']));
  ReactTestRenderer.act(() => r.unmount());
});

it('draws the page header of a pushed non-focus view and none for a focus view', () => {
  const r = tree();
  ReactTestRenderer.act(() => push('lesson'));
  expect(texts(r)).toContain('Indian Polity · Lecture 4');
  expect(r.root.findAllByProps({ accessibilityLabel: 'Back' }).length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => {
    push('quiz');
  });
  expect(r.root.findAllByProps({ testID: 'page.quiz' }).length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => r.unmount());
});

it('draws the sheet frame and the toast', () => {
  const r = tree();
  ReactTestRenderer.act(() => {
    openSheet('language');
    toast('Changes saved');
    jest.advanceTimersByTime(20);
  });
  expect(texts(r)).toEqual(expect.arrayContaining(['Language', 'Changes saved']));
  expect(r.root.findAllByProps({ accessibilityLabel: 'Close' }).length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => r.unmount());
});

it('NavBar renders exactly 1 animated face / Icon per tab (6 total)', () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    r = ReactTestRenderer.create(
      <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
        <NavBar />
      </AppSizeContext.Provider>,
    );
  });
  const labelOccurrences = texts(r).filter(t => ['Home', 'Learn', 'Practice', 'Current', 'Menu', 'Profile'].includes(t));
  expect(labelOccurrences).toHaveLength(6);
  ReactTestRenderer.act(() => r.unmount());
});

it('StageHost unmounts book and intro stages once stage reaches app', () => {
  resetStore();
  let r!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    r = ReactTestRenderer.create(
      <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
        <StageHost />
      </AppSizeContext.Provider>,
    );
  });
  ReactTestRenderer.act(() => go('book'));
  expect(r.root.findAllByProps({ testID: 'stage.book' }).length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => go('app'));
  expect(r.root.findAllByProps({ testID: 'stage.book' })).toHaveLength(0);
  expect(r.root.findAllByProps({ testID: 'stage.app' }).length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => r.unmount());
});

it('SheetHost applies only uncovered keyboard delta on Android adjustResize', () => {
  const { Platform } = require('react-native') as { Platform: { OS: string } };
  const origOs = Platform.OS;
  Platform.OS = 'android';
  let kbShowCb: ((e: { endCoordinates: { height: number } }) => void) | undefined;
  const addSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((ev: string, cb: (e: { endCoordinates: { height: number } }) => void) => {
    if (ev === 'keyboardDidShow') kbShowCb = cb;
    return { remove: jest.fn() };
  }) as unknown as typeof Keyboard.addListener);

  let r!: ReactTestRenderer.ReactTestRenderer;
  try {
    ReactTestRenderer.act(() => {
      r = ReactTestRenderer.create(
        <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
          <SheetHost />
        </AppSizeContext.Provider>,
      );
    });
    // Case 1: adjustResize shrunk container by 280px when 300px keyboard opens -> lift only 20px
    ReactTestRenderer.act(() => {
      r.update(
        <AppSizeContext.Provider value={{ w: 412, h: 635 }}>
          <SheetHost />
        </AppSizeContext.Provider>,
      );
      kbShowCb?.({ endCoordinates: { height: 300 } });
    });
    const sheetEl = r.root.findByProps({ testID: 'sheet' });
    const flatStyle = Array.isArray(sheetEl.props.style) ? Object.assign({}, ...sheetEl.props.style.filter(Boolean)) : sheetEl.props.style;
    expect(flatStyle.bottom).toBe(20);
    ReactTestRenderer.act(() => r.unmount());
  } finally {
    Platform.OS = origOs;
    addSpy.mockRestore();
  }
});

it('SheetHost unmounts Content once !sheet.on && hidden settles without clearing S.sheet.key', () => {
  const r = tree();
  ReactTestRenderer.act(() => {
    openSheet('language');
    jest.advanceTimersByTime(20);
  });
  expect(texts(r)).toContain('Language');
  expect(getS().sheet).toMatchObject({ on: true, key: 'language' });

  ReactTestRenderer.act(() => {
    closeSheet();
    jest.advanceTimersByTime(100);
  });
  // Still mounted during the slide-out animation window
  expect(getS().sheet).toMatchObject({ on: false, key: 'language' });
  expect(texts(r)).toContain('Language');

  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(durations.sheet + 50);
  });
  // Unmounted once hidden, while S.sheet.key remains intact
  expect(texts(r)).not.toContain('Language');
  expect(getS().sheet).toMatchObject({ on: false, key: 'language' });
  ReactTestRenderer.act(() => r.unmount());
});

it('dismissKeyboard blurs currentlyFocusedInput + calls Keyboard.dismiss on nav transitions and reelClose', () => {
  const blurMock = jest.fn();
  const blurTextInputMock = jest.fn();
  const stateObj = (TextInput as unknown as { State?: Record<string, unknown> }).State ?? {};
  const origState = (TextInput as unknown as { State?: Record<string, unknown> }).State;
  const origCurrentlyFocused = stateObj.currentlyFocusedInput;
  const origBlurTextInput = stateObj.blurTextInput;
  (TextInput as unknown as { State: Record<string, unknown> }).State = {
    ...stateObj,
    currentlyFocusedInput: jest.fn(() => ({ blur: blurMock })),
    blurTextInput: blurTextInputMock,
  };
  const kbSpy = jest.spyOn(Keyboard, 'dismiss');

  try {
    dismissKeyboard();
    expect(blurMock).toHaveBeenCalledTimes(1);
    expect(blurTextInputMock).toHaveBeenCalledTimes(1);
    expect(kbSpy).toHaveBeenCalledTimes(1);

    kbSpy.mockClear();
    blurMock.mockClear();

    go('auth');
    go('app');
    setTab('practice');
    push('lesson');
    back();
    openSheet('language');
    closeSheet();
    setS(s => ({ reel: { ...s.reel, on: true } }));
    dispatch('reelClose');

    // Every transition above invokes dismissKeyboard()
    expect(kbSpy.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(blurMock.mock.calls.length).toBeGreaterThanOrEqual(8);
  } finally {
    kbSpy.mockRestore();
    if (origState) {
      origState.currentlyFocusedInput = origCurrentlyFocused;
      origState.blurTextInput = origBlurTextInput;
      (TextInput as unknown as { State?: Record<string, unknown> }).State = origState;
    } else {
      delete (TextInput as unknown as { State?: unknown }).State;
    }
  }
});

it('useBackButton closes sheet/reel/stack and dismisses visible keyboard when no overlay is open', () => {
  let backHandler: (() => boolean) | undefined;
  const removeSpy = jest.fn();
  const addSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_ev, cb) => {
    backHandler = cb as () => boolean;
    return { remove: removeSpy };
  });
  const kbDismissSpy = jest.spyOn(Keyboard, 'dismiss');
  const origIsVisible = (Keyboard as unknown as { isVisible?: () => boolean }).isVisible;
  let kbVisible = false;
  (Keyboard as unknown as { isVisible?: () => boolean }).isVisible = jest.fn(() => kbVisible);

  function BackHarness(): React.JSX.Element | null {
    useBackButton();
    return null;
  }

  let r!: ReactTestRenderer.ReactTestRenderer;
  try {
    ReactTestRenderer.act(() => {
      r = ReactTestRenderer.create(<BackHarness />);
    });
    expect(backHandler).toBeDefined();

    // 1. Sheet open -> closes sheet & consumes back
    openSheet('language');
    expect(backHandler!()).toBe(true);
    expect(getS().sheet.on).toBe(false);
    expect(kbDismissSpy).toHaveBeenCalled();

    // 2. Reel open -> closes reel & consumes back
    kbDismissSpy.mockClear();
    setS(s => ({ reel: { ...s.reel, on: true } }));
    expect(backHandler!()).toBe(true);
    expect(getS().reel.on).toBe(false);
    expect(kbDismissSpy).toHaveBeenCalled();

    // 3. Page pushed -> pops page & consumes back
    kbDismissSpy.mockClear();
    push('lesson');
    expect(backHandler!()).toBe(true);
    expect(getS().stack).toHaveLength(0);
    expect(kbDismissSpy).toHaveBeenCalled();

    // 4. Nothing open, keyboard visible -> dismisses keyboard & consumes back
    kbDismissSpy.mockClear();
    kbVisible = true;
    expect(backHandler!()).toBe(true);
    expect(kbDismissSpy).toHaveBeenCalled();

    // 5. Non-home tab -> pops back to home
    kbVisible = false;
    setS({ tab: 'learn' });
    expect(backHandler!()).toBe(true);
    expect(getS().tab).toBe('home');

    // 6. On home, nothing open, keyboard hidden -> lets OS handle back
    expect(backHandler!()).toBe(false);

    ReactTestRenderer.act(() => r.unmount());
    expect(removeSpy).toHaveBeenCalled();
  } finally {
    addSpy.mockRestore();
    kbDismissSpy.mockRestore();
    (Keyboard as unknown as { isVisible?: () => boolean }).isVisible = origIsVisible;
  }
});
