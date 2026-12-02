export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  mode: ThemeMode;
  bg: string;
  surface: string;
  card: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  pillBg: string;
  pillText: string;
  dangerBg: string;
  dangerText: string;
  dangerBorder: string;
  fixedAccent: string;
  fixedBadgeBg: string;
  flexibleBadgeBg: string;
}

export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: '#ffffff',
  surface: '#f8fafc',
  card: '#ffffff',
  border: '#cbd5e1',
  text: '#000000',
  textMuted: '#475569',
  accent: '#2563eb',
  accentText: '#ffffff',
  pillBg: '#f1f5f9',
  pillText: '#0f172a',
  dangerBg: '#fef2f2',
  dangerText: '#991b1b',
  dangerBorder: '#fecaca',
  fixedAccent: '#7c3aed',
  fixedBadgeBg: '#ede9fe',
  flexibleBadgeBg: '#dbeafe',
};

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: '#000000',
  surface: '#0a0a0a',
  card: '#141414',
  border: '#262626',
  text: '#ffffff',
  textMuted: '#a3a3a3',
  accent: '#3b82f6',
  accentText: '#ffffff',
  pillBg: '#262626',
  pillText: '#f5f5f5',
  dangerBg: '#2a0f12',
  dangerText: '#fca5a5',
  dangerBorder: '#7f1d1d',
  fixedAccent: '#a78bfa',
  fixedBadgeBg: '#2e1065',
  flexibleBadgeBg: '#172554',
};

export function getThemePalette(mode: ThemeMode): ThemePalette {
  return mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}
