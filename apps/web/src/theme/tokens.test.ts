import indexCss from '../index.css?raw';
import {
  THEME_STYLE_ELEMENT_ID,
  buildThemeStylesheet,
  injectThemeStylesheet,
  palette,
  radius,
  spacing,
  themeColors,
  themeToCssVariables,
  typography,
} from './tokens';

const sourceModules = import.meta.glob('../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('Single theme token file (Story 17.1)', () => {
  it('defines matching CSS variables for both light and dark themes', () => {
    const lightVars = themeToCssVariables('light');
    const darkVars = themeToCssVariables('dark');

    expect(Object.keys(lightVars).sort()).toEqual(Object.keys(darkVars).sort());
    expect(lightVars['--accent-primary']).toBe(palette.teal[600]);
    expect(darkVars['--accent-primary']).toBe(palette.teal[500]);
    expect(lightVars['--font-sans']).toBe(typography.fontFamily.sans);
    expect(lightVars['--font-mono']).toBe(typography.fontFamily.mono);
    expect(lightVars['--radius-base']).toBe(radius.base);
    expect(lightVars['--space-4']).toBe(spacing[4]);
    expect(themeColors.light.bgSecondary).toBe(palette.white);
    expect(themeColors.light.bgSidebar).toBe(palette.white);
    expect(themeColors.light.textSidebar).toBe(palette.slate[700]);
    expect(themeColors.dark.bgSidebar).toBe(palette.slate[975]);
  });

  it('builds and injects a single stylesheet element for light and dark themes', () => {
    const css = buildThemeStylesheet();
    expect(css).toContain(":root,\n[data-theme='light']");
    expect(css).toContain("[data-theme='dark']");
    expect(css).toContain(`--accent-primary: ${palette.teal[600]};`);
    expect(css).toContain(`--accent-primary: ${palette.teal[500]};`);

    const styleEl = injectThemeStylesheet(document);
    expect(styleEl.id).toBe(THEME_STYLE_ELEMENT_ID);
    expect(document.getElementById(THEME_STYLE_ELEMENT_ID)).toBe(styleEl);

    const reused = injectThemeStylesheet(document);
    expect(reused).toBe(styleEl);
    styleEl.remove();
  });

  it('keeps apps/web/src/index.css free of hardcoded colors, fonts, and token blocks', () => {
    expect(indexCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(indexCss).not.toMatch(/\brgba?\(/);
    expect(indexCss).not.toMatch(/:root\b/);
    expect(indexCss).not.toMatch(/\[data-theme=/);
    expect(indexCss).not.toMatch(/font-family:(?!\s*var\(--)/);
    expect(indexCss).not.toMatch(/font-size:(?!\s*var\(--)/);
    expect(indexCss).not.toMatch(/border-radius:(?!\s*var\(--)/);
  });

  it('ensures every CSS variable referenced in index.css and TSX is defined in tokens.ts', () => {
    const defined = new Set(Object.keys(themeToCssVariables('light')));
    const missing: string[] = [];

    for (const match of indexCss.matchAll(/var\((--[a-z0-9-]+)(?:,|\))/g)) {
      if (!defined.has(match[1])) {
        missing.push(`index.css: ${match[1]}`);
      }
    }

    for (const [filePath, content] of Object.entries(sourceModules)) {
      if (filePath.includes('.test.')) continue;
      for (const match of content.matchAll(/var\((--[a-z0-9-]+)(?:,|\))/g)) {
        if (!defined.has(match[1])) {
          missing.push(`${filePath}: ${match[1]}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
