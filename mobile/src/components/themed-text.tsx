import { StyleSheet, Text, useWindowDimensions, type TextProps } from 'react-native';

import { Fonts, ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const compactScreen = width < 380;
  const variantStyle =
    type === 'title' && compactScreen
      ? styles.titleCompact
      : type === 'subtitle' && compactScreen
        ? styles.subtitleCompact
        : styles[type];

  return (
    <Text
      style={[
        styles.base,
        { color: theme[themeColor ?? 'text'] },
        variantStyle,
        type === 'code' && { backgroundColor: theme.backgroundElement },
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    fontFamily: Fonts.sans,
  },
  small: {
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '400',
  },
  smallBold: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  default: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
  },
  title: {
    fontSize: 40,
    fontWeight: '700',
    lineHeight: 48,
  },
  titleCompact: {
    fontSize: 32,
    fontWeight: '700',
    lineHeight: 40,
  },
  subtitle: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '600',
  },
  subtitleCompact: {
    fontSize: 23,
    lineHeight: 30,
    fontWeight: '600',
  },
  link: {
    lineHeight: 22,
    fontSize: 15,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  linkPrimary: {
    lineHeight: 22,
    fontSize: 15,
    fontWeight: '600',
    color: '#2674E8',
    textDecorationLine: 'underline',
  },
  code: {
    fontFamily: Fonts.mono,
    fontWeight: '500',
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
});
