import React from 'react';
import {
  StyleProp,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  TextInputProps,
  TextProps,
  TextStyle,
} from 'react-native';

const APP_FONT_SCALE = 0.9;
const DEFAULT_MAX_FONT_SCALE = 1.15;

function scaleFontStyle<T extends TextStyle>(style: StyleProp<T>): StyleProp<T> {
  const flat = StyleSheet.flatten(style);
  if (typeof flat?.fontSize === 'number') {
    const scaled = Math.round(flat.fontSize * APP_FONT_SCALE * 2) / 2;
    return [style, { fontSize: scaled } as T];
  }
  return style;
}

/**
 * Drop-in Text wrapper that ignores OS font magnification so sizes match across phones
 * and applies a uniform 10% reduction across app typography.
 */
export function AppText({
  allowFontScaling = false,
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  style,
  ...rest
}: TextProps) {
  return (
    <RNText
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={scaleFontStyle(style)}
      {...rest}
    />
  );
}

/**
 * Drop-in TextInput wrapper with the same OS font-scale lock and 10% size scaling.
 */
export function AppTextInput({
  allowFontScaling = false,
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  style,
  ...rest
}: TextInputProps) {
  return (
    <RNTextInput
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={scaleFontStyle(style)}
      {...rest}
    />
  );
}
