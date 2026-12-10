import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';
import type { Tone } from '../types/hub';

export const FONTS = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  extrabold: 'Manrope_800ExtraBold',
} as const;

export interface GlassyPalette {
  bg: string;
  bgDeep: string;
  surface: string;
  card: string;
  raised: string;
  inner: string;
  rim: string;
  line: string;
  ink: string;
  muted: string;
  primary: string;
  onPrimary: string;
  coral: string;
  coralBg: string;
  coralBorder: string;
  teal: string;
  tealBg: string;
  tealBorder: string;
  ochre: string;
  ochreBg: string;
  ochreBorder: string;
  inkBg: string;
  inkBorder: string;
  shadow: string;
}

export const LIGHT_GLASSY: GlassyPalette = {
  bg: '#ab8e76',
  bgDeep: '#8c6f58',
  surface: '#f6ece2',
  card: 'rgba(250, 242, 232, 0.80)',
  raised: 'rgba(255, 249, 243, 0.92)',
  inner: 'rgba(255, 250, 245, 0.62)',
  rim: 'rgba(255, 253, 246, 0.78)',
  line: 'rgba(74, 49, 33, 0.16)',
  ink: '#25201e',
  muted: '#423731',
  primary: '#261e1b',
  onPrimary: '#fffaf5',
  coral: '#a43c27',
  coralBg: 'rgba(164, 60, 39, 0.13)',
  coralBorder: 'rgba(164, 60, 39, 0.34)',
  teal: '#09644f',
  tealBg: 'rgba(9, 100, 79, 0.12)',
  tealBorder: 'rgba(9, 100, 79, 0.32)',
  ochre: '#996300',
  ochreBg: 'rgba(153, 99, 0, 0.13)',
  ochreBorder: 'rgba(153, 99, 0, 0.32)',
  inkBg: 'rgba(37, 32, 30, 0.08)',
  inkBorder: 'rgba(74, 49, 33, 0.22)',
  shadow: 'rgba(38, 24, 15, 0.20)',
};

export const DARK_GLASSY: GlassyPalette = {
  bg: '#40322b',
  bgDeep: '#291f1b',
  surface: '#3b302c',
  card: 'rgba(47, 36, 34, 0.80)',
  raised: 'rgba(80, 67, 61, 0.90)',
  inner: 'rgba(78, 61, 56, 0.66)',
  rim: 'rgba(255, 236, 212, 0.24)',
  line: 'rgba(243, 221, 198, 0.18)',
  ink: '#fff6e9',
  muted: '#e5d5c7',
  primary: '#f3ddca',
  onPrimary: '#231a16',
  coral: '#ff9177',
  coralBg: 'rgba(255, 145, 119, 0.16)',
  coralBorder: 'rgba(255, 145, 119, 0.38)',
  teal: '#75dac0',
  tealBg: 'rgba(117, 218, 192, 0.15)',
  tealBorder: 'rgba(117, 218, 192, 0.36)',
  ochre: '#f1be58',
  ochreBg: 'rgba(241, 190, 88, 0.16)',
  ochreBorder: 'rgba(241, 190, 88, 0.36)',
  inkBg: 'rgba(255, 246, 233, 0.10)',
  inkBorder: 'rgba(243, 221, 198, 0.24)',
  shadow: 'rgba(0, 0, 0, 0.42)',
};

export function getTonePalette(
  tone: Tone | undefined,
  palette: GlassyPalette
): { fg: string; bg: string; border: string } {
  switch (tone) {
    case 'teal':
      return { fg: palette.teal, bg: palette.tealBg, border: palette.tealBorder };
    case 'coral':
      return { fg: palette.coral, bg: palette.coralBg, border: palette.coralBorder };
    case 'ochre':
      return { fg: palette.ochre, bg: palette.ochreBg, border: palette.ochreBorder };
    case 'ink':
    default:
      return { fg: palette.muted, bg: palette.inkBg, border: palette.inkBorder };
  }
}

export interface SmartHomeSemanticColors {
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  cardHighlight: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentCyan: string;
  accentTurquoise: string;
  accentOrange: string;
  accentOrangeDeep: string;
  gaugeTrack: string;
  normal: string;
  normalBg: string;
  warning: string;
  warningBg: string;
  critical: string;
  criticalBg: string;
  info: string;
  infoBg: string;
  offline: string;
  offlineBg: string;
}

export interface AppTheme {
  paper: MD3Theme;
  colors: SmartHomeSemanticColors;
  glass: GlassyPalette;
  isDark: boolean;
}

export const DARK_SEMANTIC_COLORS: SmartHomeSemanticColors = {
  background: DARK_GLASSY.bgDeep,
  surface: DARK_GLASSY.surface,
  surfaceElevated: DARK_GLASSY.raised,
  surfaceMuted: DARK_GLASSY.inner,
  border: DARK_GLASSY.line,
  borderStrong: DARK_GLASSY.rim,
  cardHighlight: DARK_GLASSY.inner,
  textPrimary: DARK_GLASSY.ink,
  textSecondary: DARK_GLASSY.muted,
  textMuted: 'rgba(229, 213, 199, 0.72)',
  accentCyan: DARK_GLASSY.teal,
  accentTurquoise: DARK_GLASSY.teal,
  accentOrange: DARK_GLASSY.ochre,
  accentOrangeDeep: DARK_GLASSY.coral,
  gaugeTrack: 'rgba(243, 221, 198, 0.14)',
  normal: DARK_GLASSY.teal,
  normalBg: DARK_GLASSY.tealBg,
  warning: DARK_GLASSY.ochre,
  warningBg: DARK_GLASSY.ochreBg,
  critical: DARK_GLASSY.coral,
  criticalBg: DARK_GLASSY.coralBg,
  info: DARK_GLASSY.primary,
  infoBg: DARK_GLASSY.inkBg,
  offline: 'rgba(229, 213, 199, 0.65)',
  offlineBg: DARK_GLASSY.inkBg,
};

export const LIGHT_SEMANTIC_COLORS: SmartHomeSemanticColors = {
  background: LIGHT_GLASSY.surface,
  surface: LIGHT_GLASSY.raised,
  surfaceElevated: LIGHT_GLASSY.card,
  surfaceMuted: LIGHT_GLASSY.inner,
  border: LIGHT_GLASSY.line,
  borderStrong: LIGHT_GLASSY.rim,
  cardHighlight: LIGHT_GLASSY.inner,
  textPrimary: LIGHT_GLASSY.ink,
  textSecondary: LIGHT_GLASSY.muted,
  textMuted: 'rgba(66, 55, 49, 0.72)',
  accentCyan: LIGHT_GLASSY.teal,
  accentTurquoise: LIGHT_GLASSY.teal,
  accentOrange: LIGHT_GLASSY.ochre,
  accentOrangeDeep: LIGHT_GLASSY.coral,
  gaugeTrack: 'rgba(74, 49, 33, 0.12)',
  normal: LIGHT_GLASSY.teal,
  normalBg: LIGHT_GLASSY.tealBg,
  warning: LIGHT_GLASSY.ochre,
  warningBg: LIGHT_GLASSY.ochreBg,
  critical: LIGHT_GLASSY.coral,
  criticalBg: LIGHT_GLASSY.coralBg,
  info: LIGHT_GLASSY.primary,
  infoBg: LIGHT_GLASSY.inkBg,
  offline: 'rgba(66, 55, 49, 0.65)',
  offlineBg: LIGHT_GLASSY.inkBg,
};

export const darkAppTheme: AppTheme = {
  isDark: true,
  colors: DARK_SEMANTIC_COLORS,
  glass: DARK_GLASSY,
  paper: {
    ...MD3DarkTheme,
    roundness: 20,
    colors: {
      ...MD3DarkTheme.colors,
      primary: DARK_GLASSY.primary,
      onPrimary: DARK_GLASSY.onPrimary,
      secondary: DARK_GLASSY.teal,
      secondaryContainer: DARK_GLASSY.tealBg,
      onSecondaryContainer: DARK_GLASSY.teal,
      background: DARK_GLASSY.bgDeep,
      surface: DARK_GLASSY.surface,
      surfaceVariant: DARK_GLASSY.raised,
      onSurface: DARK_GLASSY.ink,
      onSurfaceVariant: DARK_GLASSY.muted,
      outline: DARK_GLASSY.line,
      error: DARK_GLASSY.coral,
    },
  },
};

export const lightAppTheme: AppTheme = {
  isDark: false,
  colors: LIGHT_SEMANTIC_COLORS,
  glass: LIGHT_GLASSY,
  paper: {
    ...MD3LightTheme,
    roundness: 20,
    colors: {
      ...MD3LightTheme.colors,
      primary: LIGHT_GLASSY.primary,
      onPrimary: LIGHT_GLASSY.onPrimary,
      secondary: LIGHT_GLASSY.teal,
      secondaryContainer: LIGHT_GLASSY.tealBg,
      onSecondaryContainer: LIGHT_GLASSY.teal,
      background: LIGHT_GLASSY.surface,
      surface: LIGHT_GLASSY.raised,
      surfaceVariant: LIGHT_GLASSY.card,
      onSurface: LIGHT_GLASSY.ink,
      onSurfaceVariant: LIGHT_GLASSY.muted,
      outline: LIGHT_GLASSY.line,
      error: LIGHT_GLASSY.coral,
    },
  },
};
