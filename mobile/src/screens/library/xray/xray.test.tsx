// The X-Ray screens and sheets render from the store and the handlers change S.x4 like the HTML.
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { act as dispatch } from '../../../actions';
import { __resetNavTimers, go, push } from '../../../navigation/nav';
import { AppSizeContext } from '../../../shell/AppSize';
import { PageLayer } from '../../../shell/PageLayer';
import { SheetHost } from '../../../shell/SheetHost';
import { getS, resetStore } from '../../../store';
import MenuTab from '../../tabs/MenuTab';
import { mAct, menuHits } from '../../tabs/menu/menuLogic';
import { insText, sumInfo, termCount, scanBy, subN } from './x4';
import { x4DeleteScan } from './x4Actions';
import { mix } from '../mix';

jest.useFakeTimers();

let mounted: ReactTestRenderer.ReactTestRenderer | undefined;

function tree(): ReactTestRenderer.ReactTestRenderer {
  let r!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    r = ReactTestRenderer.create(
      <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
        <PageLayer />
        <SheetHost />
      </AppSizeContext.Provider>,
    );
  });
  mounted = r;
  return r;
}
const texts = (r: ReactTestRenderer.ReactTestRenderer): string =>
  r.root
    .findAll(n => typeof n.type === 'string' && (n.type as string) === 'Text')
    .map(n => n.children.filter(c => typeof c === 'string').join(''))
    .join('|');

beforeEach(() => {
  ReactTestRenderer.act(() => {
    __resetNavTimers();
    resetStore();
    go('app');
  });
});

afterEach(() => {
  if (mounted) {
    const cur = mounted;
    mounted = undefined;
    ReactTestRenderer.act(() => cur.unmount());
  }
});

test('helpers', () => {
  const sc = scanBy('arb');
  expect(termCount(sc, 'BITs')).toBe(1);
  expect(insText(sc, 2)).toMatch(/^The Arbitration and Conciliation Act, 1996 covers/);
  expect(sumInfo(sc, { 'arb:0': 1 }).title).toBe('3 insights left to explore');
  expect(mix('#1B8AD3', 35, '#FFFFFF')).toBe('rgb(175, 214, 240)');
});

test('library and reader render', () => {
  const r = tree();
  ReactTestRenderer.act(() => push('xrayhome'));
  ReactTestRenderer.act(() => jest.advanceTimersByTime(500));
  expect(texts(r)).toContain('Past Polity scans');
  ReactTestRenderer.act(() => dispatch('push:xray:celeb'));
  ReactTestRenderer.act(() => jest.advanceTimersByTime(500));
  expect(getS().x4.scan).toBe('celeb');
  expect(texts(r)).toContain('How celebrities become intimates, enter our lives');
  ReactTestRenderer.act(() => dispatch('x4Ins:1'));
  ReactTestRenderer.act(() => jest.advanceTimersByTime(500));
  expect(getS().x4.seen['celeb:1']).toBe(1);
  expect(texts(r)).toContain('Key insight 2');
  ReactTestRenderer.act(() => dispatch('x4Tab:2'));
  ReactTestRenderer.act(() => dispatch('x4Mcq:0'));
  expect(texts(r)).toContain('Not quite · correct answer (B)');
  ReactTestRenderer.act(() => dispatch('x4Term:CCPA'));
  ReactTestRenderer.act(() => jest.advanceTimersByTime(500));
  expect(texts(r)).toContain('Central Consumer Protection Authority');
});

test('MenuTab surfaces X-Ray Reader and Xrayhome supports Science and deletion', () => {
  expect(mAct('xrayhome')).toBe('push:xrayhome');
  expect(menuHits('xray')).toContain('xrayhome');
  expect(subN('snt')).toBe('Science');

  let rMenu!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    rMenu = ReactTestRenderer.create(
      <AppSizeContext.Provider value={{ w: 412, h: 915 }}>
        <MenuTab />
      </AppSizeContext.Provider>,
    );
  });
  expect(texts(rMenu)).toContain('X-Ray Reader');
  const menuTile = rMenu.root.findByProps({ testID: 'menu.tile.xrayhome' });
  ReactTestRenderer.act(() => {
    menuTile.props.onPress();
    jest.advanceTimersByTime(500);
  });
  expect(getS().stack[getS().stack.length - 1].id).toBe('xrayhome');
  ReactTestRenderer.act(() => rMenu.unmount());

  const r = tree();
  ReactTestRenderer.act(() => push('xrayhome'));
  ReactTestRenderer.act(() => jest.advanceTimersByTime(500));
  expect(r.root.findByProps({ testID: 'xrayhome.sub.snt' })).toBeTruthy();

  const beforeLen = getS().XSC.length;
  ReactTestRenderer.act(() => x4DeleteScan('arb'));
  expect(getS().XSC.length).toBe(beforeLen - 1);

  // Staged image preview renders Target Isolated & Execute Semantic Analysis
  const { setS } = require('../../../store');
  ReactTestRenderer.act(() => {
    setS((s: ReturnType<typeof getS>) => ({
      x4: {
        ...s.x4,
        staged: {
          uri: 'file:///tmp/polity.jpg',
          name: 'polity_page.jpg',
          mimeType: 'image/jpeg',
          size: 1024,
          kind: 'img',
        },
      },
    }));
  });
  expect(texts(r)).toContain('Target Isolated');
  expect(texts(r)).toContain('Execute Semantic Analysis');

  // Pagination caps initial rendered cards for large scan libraries
  const baseScan = getS().XSC[0];
  const manyScans = Array.from({ length: 20 }, (_, i) => ({ ...baseScan, id: `bulk-${i}`, s: 'polity', t: `Scan ${i}` }));
  ReactTestRenderer.act(() => {
    setS((s: ReturnType<typeof getS>) => ({ XSC: manyScans, x4: { ...s.x4, sub: 'polity', staged: null } }));
  });
  const showMoreBtn = r.root.findByProps({ testID: 'xrayhome.showMore' });
  expect(texts(r)).toContain('Show 5 more (5 remaining)');
  ReactTestRenderer.act(() => {
    showMoreBtn.props.onPress();
  });
  expect(texts(r)).toContain('Scan 19');

  ReactTestRenderer.act(() => {
    r.unmount();
    jest.runOnlyPendingTimers();
  });
});
