import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Tracks soft keyboard height on Android so views and modals resize cleanly
 * when edgeToEdgeEnabled disables native windowSoftInputMode="adjustResize".
 */
export function useAndroidKeyboardHeight(): number {
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      const nextHeight = event.endCoordinates?.height ?? 0;
      setKeyboardHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight((prev) => (prev === 0 ? prev : 0));
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return keyboardHeight;
}
