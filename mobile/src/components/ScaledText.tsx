import React from 'react';
import {
  Text as RNText,
  TextInput as RNTextInput,
  TextInputProps,
  TextProps,
} from 'react-native';

const DEFAULT_MAX_FONT_SCALE = 1.15;

/**
 * Drop-in Text wrapper that caps system font scaling so large phone accessibility
 * font sizes do not clip or break card/button layouts across devices.
 */
export function AppText({
  allowFontScaling = true,
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  ...rest
}: TextProps) {
  return (
    <RNText
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
    />
  );
}

/**
 * Drop-in TextInput wrapper with the same safe maximum font scale cap.
 */
export function AppTextInput({
  allowFontScaling = true,
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  ...rest
}: TextInputProps) {
  return (
    <RNTextInput
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
    />
  );
}
