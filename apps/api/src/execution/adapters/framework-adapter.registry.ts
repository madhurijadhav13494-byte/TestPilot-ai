import {
  ALL_FRAMEWORK_ADAPTERS,
  normalizeAdapterToken,
  type FrameworkAdapter,
} from '../../adapters';

export type { FrameworkAdapter };

export const BUILTIN_FRAMEWORK_ADAPTERS: readonly FrameworkAdapter[] = ALL_FRAMEWORK_ADAPTERS;

export class FrameworkAdapterRegistry {
  private readonly adapters = new Map<string, FrameworkAdapter>();

  constructor(initialAdapters: readonly FrameworkAdapter[] = BUILTIN_FRAMEWORK_ADAPTERS) {
    for (const adapter of initialAdapters) {
      this.registerAdapter(adapter);
    }
  }

  registerAdapter(adapter: FrameworkAdapter): void {
    const key = normalizeAdapterToken(adapter.id);
    if (!key) {
      throw new Error('Framework adapter id must not be empty');
    }
    this.adapters.set(key, adapter);
  }

  listAdapters(): FrameworkAdapter[] {
    return Array.from(this.adapters.values());
  }

  getAdapter(name: string): FrameworkAdapter | undefined {
    const norm = normalizeAdapterToken(name);
    if (!norm) return undefined;
    const direct = this.adapters.get(norm);
    if (direct) return direct;
    for (const adapter of this.adapters.values()) {
      if (adapter.matches(norm)) {
        return adapter;
      }
    }
    return undefined;
  }

  resolveAdapter(rawLanguage?: string | null, rawFramework?: string | null): FrameworkAdapter {
    const fw = (rawFramework ?? '').trim();
    if (fw) {
      const byFramework = this.getAdapter(fw);
      if (byFramework) {
        return byFramework;
      }
    }

    const lang = (rawLanguage ?? '').trim().toLowerCase();
    if (lang.includes('python') || lang === 'py') {
      return this.getAdapter('pytest')!;
    }
    if (lang.includes('java') && !lang.includes('javascript')) {
      return this.getAdapter('junit')!;
    }
    if (lang === 'go' || lang === 'golang') {
      return this.getAdapter('go-test')!;
    }
    if (
      lang.includes('typescript') ||
      lang.includes('javascript') ||
      lang.includes('node')
    ) {
      return this.getAdapter('vitest')!;
    }

    return this.getAdapter('vitest')!;
  }
}

export const defaultFrameworkAdapterRegistry = new FrameworkAdapterRegistry();
