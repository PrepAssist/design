import { Keyboard, TextInput } from 'react-native';

interface TextInputStateLike {
  currentlyFocusedInput?: () => ({ blur?: () => void } | null | undefined);
  blurTextInput?: (input: unknown) => void;
}

/**
 * Blurs any focused native text input and dismisses the active software keyboard
 * safely across iOS, Android, and headless/Jest test runtimes.
 */
export function dismissKeyboard(): void {
  try {
    const state = (TextInput as unknown as { State?: TextInputStateLike })?.State;
    const focused = state?.currentlyFocusedInput?.();
    if (focused) {
      if (typeof focused.blur === 'function') {
        focused.blur();
      }
      if (typeof state?.blurTextInput === 'function') {
        state.blurTextInput(focused);
      }
    }
  } catch {
    // Safe no-op in headless/test environments
  }
  try {
    if (typeof Keyboard?.dismiss === 'function') {
      Keyboard.dismiss();
    }
  } catch {
    // Safe no-op in headless/test environments
  }
}
