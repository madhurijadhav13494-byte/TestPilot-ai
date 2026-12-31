export type ThemeMode = 'light' | 'dark';

export const palette = {
  slate: {
    50: '#f8fafc',
    100: '#f1f5f9',
    200: '#e2e8f0',
    300: '#cbd5e1',
    400: '#94a3b8',
    500: '#64748b',
    600: '#475569',
    700: '#334155',
    800: '#1e293b',
    900: '#0f172a',
    950: '#020617',
  },
  teal: {
    50: '#f0fdfa',
    100: '#ccfbf1',
    200: '#99f6e4',
    300: '#5eead4',
    400: '#2dd4bf',
    500: '#14b8a6',
    600: '#0d9488',
    700: '#0f766e',
    800: '#115e59',
    900: '#134e4a',
    950: '#042f2e',
  },
  semantic: {
    successLight: '#047857',
    successDark: '#34d399',
    warningLight: '#b45309',
    warningDark: '#fbbf24',
    errorLight: '#b91c1c',
    errorDark: '#f87171',
  },
} as const;

export const themeColors = {
  light: {
    bgPrimary: palette.slate[50],
    bgSecondary: '#ffffff',
    bgTertiary: palette.slate[100],
    bgSidebar: palette.slate[900],
    textPrimary: palette.slate[900],
    textSecondary: palette.slate[600],
    textMuted: palette.slate[500],
    textSidebar: palette.slate[200],
    textSidebarMuted: palette.slate[400],
    borderColor: palette.slate[200],
    borderSidebar: palette.slate[800],
    accentPrimary: palette.teal[600],
    accentHover: palette.teal[700],
    accentSoft: 'rgba(13, 148, 136, 0.12)',
    accentSidebarSoft: 'rgba(20, 184, 166, 0.18)',
    accentSidebarText: palette.teal[300],
    statusOkBg: 'rgba(16, 185, 129, 0.12)',
    statusOkText: palette.semantic.successLight,
    statusWarnBg: 'rgba(245, 158, 11, 0.12)',
    statusWarnText: palette.semantic.warningLight,
    statusErrBg: 'rgba(239, 68, 68, 0.12)',
    statusErrText: palette.semantic.errorLight,
    shadowSm: '0 1px 2px rgba(15, 23, 42, 0.06)',
    shadowMd: '0 4px 12px rgba(15, 23, 42, 0.08)',
  },
  dark: {
    bgPrimary: palette.slate[950],
    bgSecondary: palette.slate[900],
    bgTertiary: palette.slate[800],
    bgSidebar: '#060c1a',
    textPrimary: palette.slate[50],
    textSecondary: palette.slate[300],
    textMuted: palette.slate[400],
    textSidebar: palette.slate[200],
    textSidebarMuted: palette.slate[400],
    borderColor: palette.slate[800],
    borderSidebar: palette.slate[800],
    accentPrimary: palette.teal[500],
    accentHover: palette.teal[400],
    accentSoft: 'rgba(20, 184, 166, 0.16)',
    accentSidebarSoft: 'rgba(20, 184, 166, 0.2)',
    accentSidebarText: palette.teal[300],
    statusOkBg: 'rgba(16, 185, 129, 0.18)',
    statusOkText: palette.semantic.successDark,
    statusWarnBg: 'rgba(245, 158, 11, 0.18)',
    statusWarnText: palette.semantic.warningDark,
    statusErrBg: 'rgba(239, 68, 68, 0.18)',
    statusErrText: palette.semantic.errorDark,
    shadowSm: '0 1px 2px rgba(0, 0, 0, 0.35)',
    shadowMd: '0 8px 24px rgba(0, 0, 0, 0.45)',
  },
} as const;

export const typography = {
  fontFamily: {
    sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  },
  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    base: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
  },
  fontWeight: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
  lineHeight: {
    tight: 1.25,
    normal: 1.5,
    relaxed: 1.625,
  },
  letterSpacing: {
    tight: '-0.02em',
    normal: '0em',
    wide: '0.04em',
  },
} as const;

export const radius = {
  none: '0px',
  sm: '4px',
  base: '8px',
  md: '8px',
  lg: '12px',
  xl: '16px',
  full: '9999px',
} as const;

export const spacing = {
  0: '0px',
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
  8: '32px',
  10: '40px',
  12: '48px',
  16: '64px',
} as const;

export const layout = {
  sidebarWidth: '260px',
  headerHeight: '64px',
  contentMaxWidth: '1160px',
} as const;

export const tokens = {
  palette,
  colors: themeColors,
  typography,
  radius,
  spacing,
  layout,
} as const;

export function themeToCssVariables(theme: ThemeMode): Record<string, string> {
  const c = themeColors[theme];
  return {
    '--bg-primary': c.bgPrimary,
    '--bg-secondary': c.bgSecondary,
    '--bg-tertiary': c.bgTertiary,
    '--bg-sidebar': c.bgSidebar,
    '--text-primary': c.textPrimary,
    '--text-secondary': c.textSecondary,
    '--text-muted': c.textMuted,
    '--text-sidebar': c.textSidebar,
    '--text-sidebar-muted': c.textSidebarMuted,
    '--border-color': c.borderColor,
    '--border-sidebar': c.borderSidebar,
    '--accent-primary': c.accentPrimary,
    '--accent-hover': c.accentHover,
    '--accent-soft': c.accentSoft,
    '--accent-sidebar-soft': c.accentSidebarSoft,
    '--accent-sidebar-text': c.accentSidebarText,
    '--status-ok-bg': c.statusOkBg,
    '--status-ok-text': c.statusOkText,
    '--status-warn-bg': c.statusWarnBg,
    '--status-warn-text': c.statusWarnText,
    '--status-err-bg': c.statusErrBg,
    '--status-err-text': c.statusErrText,
    '--shadow-sm': c.shadowSm,
    '--shadow-md': c.shadowMd,
    '--font-sans': typography.fontFamily.sans,
    '--font-mono': typography.fontFamily.mono,
    '--radius-sm': radius.sm,
    '--radius-base': radius.base,
    '--radius-md': radius.md,
    '--radius-lg': radius.lg,
    '--radius-xl': radius.xl,
    '--radius-full': radius.full,
    '--space-1': spacing[1],
    '--space-2': spacing[2],
    '--space-3': spacing[3],
    '--space-4': spacing[4],
    '--space-5': spacing[5],
    '--space-6': spacing[6],
    '--space-8': spacing[8],
    '--space-10': spacing[10],
    '--space-12': spacing[12],
    '--space-16': spacing[16],
    '--sidebar-width': layout.sidebarWidth,
    '--header-height': layout.headerHeight,
    '--content-max-width': layout.contentMaxWidth,
  };
}

export function applyThemeTokens(element: HTMLElement, theme: ThemeMode): void {
  const vars = themeToCssVariables(theme);
  for (const [key, value] of Object.entries(vars)) {
    element.style.setProperty(key, value);
  }
}
