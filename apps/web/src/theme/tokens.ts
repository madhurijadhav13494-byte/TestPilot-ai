export type ThemeMode = 'light' | 'dark';

export const SCREEN_STATES = ['loading', 'empty', 'error', 'filled'] as const;
export type ScreenStateMode = (typeof SCREEN_STATES)[number];

export const palette = {
  white: '#ffffff',
  black: '#000000',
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
    975: '#060c1a',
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
    bgSecondary: palette.white,
    bgTertiary: palette.slate[100],
    bgSidebar: palette.white,
    textPrimary: palette.slate[900],
    textSecondary: palette.slate[600],
    textMuted: palette.slate[600],
    textOnAccent: palette.white,
    textSidebar: palette.slate[700],
    textSidebarMuted: palette.slate[500],
    borderColor: palette.slate[200],
    borderSidebar: palette.slate[200],
    accentPrimary: palette.teal[600],
    accentHover: palette.teal[700],
    accentSoft: 'rgba(13, 148, 136, 0.12)',
    accentBorder: 'rgba(13, 148, 136, 0.24)',
    accentSidebarSoft: 'rgba(13, 148, 136, 0.1)',
    accentSidebarText: palette.teal[700],
    sidebarHoverBg: palette.slate[100],
    sidebarHoverText: palette.slate[900],
    sidebarActiveBorder: 'rgba(13, 148, 136, 0.28)',
    brandGradientStart: palette.teal[600],
    brandGradientEnd: palette.slate[900],
    backdropBg: 'rgba(2, 6, 23, 0.5)',
    statusOkBg: 'rgba(16, 185, 129, 0.12)',
    statusOkBorder: 'rgba(16, 185, 129, 0.25)',
    statusOkText: palette.semantic.successLight,
    statusWarnBg: 'rgba(245, 158, 11, 0.12)',
    statusWarnBorder: 'rgba(245, 158, 11, 0.25)',
    statusWarnText: palette.semantic.warningLight,
    statusErrBg: 'rgba(239, 68, 68, 0.12)',
    statusErrBorder: 'rgba(239, 68, 68, 0.25)',
    statusErrText: palette.semantic.errorLight,
    shadowSm: '0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
    shadowMd: '0 8px 20px -4px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)',
  },
  dark: {
    bgPrimary: palette.slate[950],
    bgSecondary: palette.slate[900],
    bgTertiary: palette.slate[800],
    bgSidebar: palette.slate[975],
    textPrimary: palette.slate[50],
    textSecondary: palette.slate[300],
    textMuted: palette.slate[400],
    textOnAccent: palette.white,
    textSidebar: palette.slate[200],
    textSidebarMuted: palette.slate[400],
    borderColor: palette.slate[800],
    borderSidebar: palette.slate[800],
    accentPrimary: palette.teal[500],
    accentHover: palette.teal[400],
    accentSoft: 'rgba(20, 184, 166, 0.16)',
    accentBorder: 'rgba(20, 184, 166, 0.32)',
    accentSidebarSoft: 'rgba(20, 184, 166, 0.2)',
    accentSidebarText: palette.teal[300],
    sidebarHoverBg: 'rgba(148, 163, 184, 0.14)',
    sidebarHoverText: palette.white,
    sidebarActiveBorder: 'rgba(20, 184, 166, 0.35)',
    brandGradientStart: palette.teal[500],
    brandGradientEnd: palette.slate[900],
    backdropBg: 'rgba(2, 6, 23, 0.65)',
    statusOkBg: 'rgba(16, 185, 129, 0.18)',
    statusOkBorder: 'rgba(16, 185, 129, 0.35)',
    statusOkText: palette.semantic.successDark,
    statusWarnBg: 'rgba(245, 158, 11, 0.18)',
    statusWarnBorder: 'rgba(245, 158, 11, 0.35)',
    statusWarnText: palette.semantic.warningDark,
    statusErrBg: 'rgba(239, 68, 68, 0.18)',
    statusErrBorder: 'rgba(239, 68, 68, 0.35)',
    statusErrText: palette.semantic.errorDark,
    shadowSm: '0 1px 3px rgba(0, 0, 0, 0.4)',
    shadowMd: '0 10px 28px -4px rgba(0, 0, 0, 0.55)',
  },
} as const;

export const typography = {
  fontFamily: {
    sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  },
  fontSize: {
    '2xs': '0.6875rem',
    xs: '0.75rem',
    'sm-tight': '0.8125rem',
    sm: '0.875rem',
    'base-tight': '0.9375rem',
    base: '1rem',
    'md-lg': '1.0625rem',
    lg: '1.125rem',
    'lg-xl': '1.1875rem',
    xl: '1.25rem',
    'xl-plus': '1.375rem',
    '2xl': '1.5rem',
    '2xl-plus': '1.625rem',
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
    snug: 1.4,
    normal: 1.5,
    relaxed: 1.6,
    loose: 1.625,
  },
  letterSpacing: {
    tight: '-0.02em',
    normal: '0em',
    wide: '0.04em',
    wider: '0.06em',
  },
} as const;

export const radius = {
  none: '0px',
  sm: '4px',
  inner: '6px',
  base: '8px',
  md: '8px',
  lg: '12px',
  xl: '16px',
  full: '9999px',
} as const;

export const spacing = {
  0: '0px',
  '0.5': '2px',
  1: '4px',
  '1.5': '6px',
  2: '8px',
  '2.5': '10px',
  3: '12px',
  '3.5': '14px',
  4: '16px',
  '4.5': '18px',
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

export const THEME_STYLE_ELEMENT_ID = 'teatpilot-theme-tokens';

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
    '--text-on-accent': c.textOnAccent,
    '--text-sidebar': c.textSidebar,
    '--text-sidebar-muted': c.textSidebarMuted,
    '--border-color': c.borderColor,
    '--border-sidebar': c.borderSidebar,
    '--accent-primary': c.accentPrimary,
    '--accent-hover': c.accentHover,
    '--accent-soft': c.accentSoft,
    '--accent-border': c.accentBorder,
    '--accent-sidebar-soft': c.accentSidebarSoft,
    '--accent-sidebar-text': c.accentSidebarText,
    '--sidebar-hover-bg': c.sidebarHoverBg,
    '--sidebar-hover-text': c.sidebarHoverText,
    '--sidebar-active-border': c.sidebarActiveBorder,
    '--brand-gradient-start': c.brandGradientStart,
    '--brand-gradient-end': c.brandGradientEnd,
    '--backdrop-bg': c.backdropBg,
    '--status-ok-bg': c.statusOkBg,
    '--status-ok-border': c.statusOkBorder,
    '--status-ok-text': c.statusOkText,
    '--status-warn-bg': c.statusWarnBg,
    '--status-warn-border': c.statusWarnBorder,
    '--status-warn-text': c.statusWarnText,
    '--status-err-bg': c.statusErrBg,
    '--status-err-border': c.statusErrBorder,
    '--status-err-text': c.statusErrText,
    '--shadow-sm': c.shadowSm,
    '--shadow-md': c.shadowMd,
    '--font-sans': typography.fontFamily.sans,
    '--font-mono': typography.fontFamily.mono,
    '--font-size-2xs': typography.fontSize['2xs'],
    '--font-size-xs': typography.fontSize.xs,
    '--font-size-sm-tight': typography.fontSize['sm-tight'],
    '--font-size-sm': typography.fontSize.sm,
    '--font-size-base-tight': typography.fontSize['base-tight'],
    '--font-size-base': typography.fontSize.base,
    '--font-size-md-lg': typography.fontSize['md-lg'],
    '--font-size-lg': typography.fontSize.lg,
    '--font-size-lg-xl': typography.fontSize['lg-xl'],
    '--font-size-xl': typography.fontSize.xl,
    '--font-size-xl-plus': typography.fontSize['xl-plus'],
    '--font-size-2xl': typography.fontSize['2xl'],
    '--font-size-2xl-plus': typography.fontSize['2xl-plus'],
    '--font-size-3xl': typography.fontSize['3xl'],
    '--font-weight-regular': String(typography.fontWeight.regular),
    '--font-weight-medium': String(typography.fontWeight.medium),
    '--font-weight-semibold': String(typography.fontWeight.semibold),
    '--font-weight-bold': String(typography.fontWeight.bold),
    '--line-height-tight': String(typography.lineHeight.tight),
    '--line-height-snug': String(typography.lineHeight.snug),
    '--line-height-normal': String(typography.lineHeight.normal),
    '--line-height-relaxed': String(typography.lineHeight.relaxed),
    '--line-height-loose': String(typography.lineHeight.loose),
    '--letter-spacing-tight': typography.letterSpacing.tight,
    '--letter-spacing-normal': typography.letterSpacing.normal,
    '--letter-spacing-wide': typography.letterSpacing.wide,
    '--letter-spacing-wider': typography.letterSpacing.wider,
    '--radius-none': radius.none,
    '--radius-sm': radius.sm,
    '--radius-inner': radius.inner,
    '--radius-base': radius.base,
    '--radius-md': radius.md,
    '--radius-lg': radius.lg,
    '--radius-xl': radius.xl,
    '--radius-full': radius.full,
    '--space-0': spacing[0],
    '--space-0-5': spacing['0.5'],
    '--space-1': spacing[1],
    '--space-1-5': spacing['1.5'],
    '--space-2': spacing[2],
    '--space-2-5': spacing['2.5'],
    '--space-3': spacing[3],
    '--space-3-5': spacing['3.5'],
    '--space-4': spacing[4],
    '--space-4-5': spacing['4.5'],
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

function serializeVariables(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, value]) => `  ${key}: ${value};`)
    .join('\n');
}

export function buildThemeStylesheet(): string {
  const lightVars = serializeVariables(themeToCssVariables('light'));
  const darkVars = serializeVariables(themeToCssVariables('dark'));
  return `:root,\n[data-theme='light'] {\n  color-scheme: light;\n${lightVars}\n}\n\n[data-theme='dark'] {\n  color-scheme: dark;\n${darkVars}\n}\n`;
}

export function injectThemeStylesheet(doc: Document = document): HTMLStyleElement {
  let styleEl = doc.getElementById(THEME_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = THEME_STYLE_ELEMENT_ID;
    doc.head.appendChild(styleEl);
  }
  styleEl.textContent = buildThemeStylesheet();
  return styleEl;
}

export function applyThemeTokens(element: HTMLElement, theme: ThemeMode): void {
  const vars = themeToCssVariables(theme);
  for (const [key, value] of Object.entries(vars)) {
    element.style.setProperty(key, value);
  }
}
