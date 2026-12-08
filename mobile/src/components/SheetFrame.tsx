// Source: PrepAssist.html L6916-L6916 (sheetFrame), L2821-L2825 (.sh-grab, .sh-head, .sh-body), L2979-L2979 (.sh-head h3 weight and tracking)
// The standard sheet content: grab handle, head with title and close button, scrolling body.
// Computed (reference/android/sheet-language):
//   .sh-grab  38 x 4, radius 2, --rule-2, margin 10px auto 2px. Decorative: it does nothing in the HTML.
//   .sh-head  padding 8px 20px 10px, row, space-between, centred -> 56 px tall
//   h3        Inter Tight 700 22px / 31.9px, letter-spacing -0.55px (-.025em)
//   .circ     close button, data-act="closeSheet"
//   .sh-body  padding 0 20px max(24px, --sab), scrolls when the sheet reaches its max height
import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ScrollViewProps, StyleProp, ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { closeSheet } from '../navigation/nav';
import { dismissKeyboard } from '../shell/keyboard';
import { font } from '../theme/fonts';
import { palettes } from '../theme/tokens';
import { Txt } from '../theme/Txt';
import { useInsets } from '../theme/useTheme';
import { Circ } from './Circ';

export interface SheetFrameProps {
  title: string;
  children?: React.ReactNode;
  /** data-act="closeSheet" on the close button. Default closeSheet(). */
  onClose?: () => void;
  /** .sh-grab colour when a rule overrides it (#sheet:has(.x4s) .sh-grab, L9683). Default --rule-2. */
  grabColor?: string;
  /** Extra style for the .sh-body content (inline `style=""` overrides in the HTML). */
  bodyStyle?: StyleProp<ViewStyle>;
  /** Extra props for the body scroller (keyboardShouldPersistTaps, ref …). */
  scrollProps?: Omit<ScrollViewProps, 'children' | 'contentContainerStyle' | 'style'>;
  /** testID prefix: `<sheet>.close`, `<sheet>.title`, `<sheet>.body`. */
  testID?: string;
}

const styles = StyleSheet.create({
  grab: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: palettes.free.rule2,
    marginTop: 10,
    marginBottom: 2,
    alignSelf: 'center',
    flexShrink: 0,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 10,
    flexShrink: 0,
  },
  h3: {
    flexShrink: 1,
    minWidth: 0,
    ...font('serif', 700),
    fontSize: 22,
    lineHeight: 31.9,
    letterSpacing: -0.55,
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: 20,
  },
});

/** `<div class="sh-grab"></div>` on its own, for sheets that build their own head (mentor, purchase …). */
export function SheetGrab({ color }: { color?: string }): React.JSX.Element {
  return <View style={[styles.grab, color ? { backgroundColor: color } : null]} />;
}

export function SheetFrame({
  title,
  children,
  onClose = closeSheet,
  grabColor,
  bodyStyle,
  scrollProps,
  testID,
}: SheetFrameProps): React.JSX.Element {
  const { sab } = useInsets();
  const handleClose = useCallback(() => {
    dismissKeyboard();
    onClose();
  }, [onClose]);
  const contentStyle = useMemo(
    () => [styles.bodyContent, { paddingBottom: Math.max(24, sab + 14) }, bodyStyle],
    [sab, bodyStyle],
  );
  return (
    <>
      <SheetGrab color={grabColor} />
      <View style={styles.head}>
        <Txt style={styles.h3} testID={testID ? `${testID}.title` : undefined}>
          {title}
        </Txt>
        <Circ icon="close" label="Close" onPress={handleClose} testID={testID ? `${testID}.close` : undefined} />
      </View>
      <KeyboardAwareScrollView
        bottomOffset={24}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        {...scrollProps}
        style={styles.body}
        contentContainerStyle={contentStyle}
        testID={testID ? `${testID}.body` : undefined}>
        {children}
      </KeyboardAwareScrollView>
    </>
  );
}
