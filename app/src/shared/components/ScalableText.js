import { StyleSheet, Text as NativeText } from 'react-native';
import { useTypography } from './TypographyContext';

export function scaleTextStyle(style, enabled) {
  if (!enabled) return style;
  const flattened = StyleSheet.flatten(style) || {};
  const scale = 1.25;
  const overrides = { fontSize: (typeof flattened.fontSize === 'number' ? flattened.fontSize : 14) * scale };
  if (typeof flattened.lineHeight === 'number') overrides.lineHeight = flattened.lineHeight * scale;
  return [style, overrides];
}

export default function ScalableText({ style, ...props }) {
  const { elderlyMode } = useTypography();
  return <NativeText {...props} style={scaleTextStyle(style, elderlyMode)} />;
}
