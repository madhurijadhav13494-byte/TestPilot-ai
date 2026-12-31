import type { ExecutionEnvironmentId } from '../execution.types';

export interface FrameworkAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly language: 'python' | 'node' | 'java' | 'go' | string;
  readonly environmentId: ExecutionEnvironmentId;
  readonly dockerfilePath: string;
  readonly aliases: readonly string[];
  readonly discoveryCommand: readonly string[];
  buildRunCommand(targets: readonly string[]): string[];
  matches(frameworkHint: string): boolean;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s]+/g, '-');
}

function createStaticAdapter(config: {
  id: string;
  displayName: string;
  language: 'python' | 'node' | 'java' | 'go';
  environmentId: ExecutionEnvironmentId;
  dockerfilePath: string;
  aliases: string[];
  discoveryCommand: string[];
  baseCommand: string[];
  targetFlag?: string;
}): FrameworkAdapter {
  const normalizedSet = new Set([config.id, ...config.aliases].map(normalizeToken));
  return {
    id: config.id,
    displayName: config.displayName,
    language: config.language,
    environmentId: config.environmentId,
    dockerfilePath: config.dockerfilePath,
    aliases: config.aliases,
    discoveryCommand: config.discoveryCommand,
    buildRunCommand(targets: readonly string[]): string[] {
      const cleanTargets = targets.map((t) => t.trim()).filter((t) => t.length > 0);
      if (cleanTargets.length === 0) {
        return [...config.baseCommand];
      }
      if (config.targetFlag) {
        return [...config.baseCommand, `${config.targetFlag}${cleanTargets.join(',')}`];
      }
      return [...config.baseCommand, ...cleanTargets];
    },
    matches(frameworkHint: string): boolean {
      const norm = normalizeToken(frameworkHint);
      return norm.length > 0 && normalizedSet.has(norm);
    },
  };
}

export const BUILTIN_FRAMEWORK_ADAPTERS: readonly FrameworkAdapter[] = [
  createStaticAdapter({
    id: 'pytest',
    displayName: 'Pytest',
    language: 'python',
    environmentId: 'python-3.12',
    dockerfilePath: 'workers/environments/python/Dockerfile',
    aliases: ['py.test'],
    discoveryCommand: ['pytest', '--collect-only', '-q'],
    baseCommand: ['pytest', '-q'],
  }),
  createStaticAdapter({
    id: 'unittest',
    displayName: 'Python Unittest',
    language: 'python',
    environmentId: 'python-3.12',
    dockerfilePath: 'workers/environments/python/Dockerfile',
    aliases: ['python-unittest'],
    discoveryCommand: ['python3', '-m', 'unittest', 'discover', '--help'],
    baseCommand: ['python3', '-m', 'unittest', 'discover'],
  }),
  createStaticAdapter({
    id: 'jest',
    displayName: 'Jest',
    language: 'node',
    environmentId: 'node-22',
    dockerfilePath: 'workers/environments/node/Dockerfile',
    aliases: ['jest-js', 'jest-ts'],
    discoveryCommand: ['npx', 'jest', '--listTests'],
    baseCommand: ['npx', 'jest', '--ci'],
  }),
  createStaticAdapter({
    id: 'vitest',
    displayName: 'Vitest',
    language: 'node',
    environmentId: 'node-22',
    dockerfilePath: 'workers/environments/node/Dockerfile',
    aliases: ['vite-test'],
    discoveryCommand: ['npx', 'vitest', 'list'],
    baseCommand: ['npx', 'vitest', 'run'],
  }),
  createStaticAdapter({
    id: 'playwright',
    displayName: 'Playwright',
    language: 'node',
    environmentId: 'node-22',
    dockerfilePath: 'workers/environments/node/Dockerfile',
    aliases: ['pw', 'playwright-test'],
    discoveryCommand: ['npx', 'playwright', 'test', '--list'],
    baseCommand: ['npx', 'playwright', 'test'],
  }),
  createStaticAdapter({
    id: 'junit',
    displayName: 'JUnit',
    language: 'java',
    environmentId: 'java-21',
    dockerfilePath: 'workers/environments/java/Dockerfile',
    aliases: ['junit5', 'junit4', 'maven', 'gradle'],
    discoveryCommand: ['mvn', '-q', 'test-compile'],
    baseCommand: ['mvn', '-q', 'test'],
    targetFlag: '-Dtest=',
  }),
  createStaticAdapter({
    id: 'testng',
    displayName: 'TestNG',
    language: 'java',
    environmentId: 'java-21',
    dockerfilePath: 'workers/environments/java/Dockerfile',
    aliases: ['test-ng'],
    discoveryCommand: ['mvn', '-q', 'test-compile'],
    baseCommand: ['mvn', '-q', 'test', '-Dgroups=testng'],
    targetFlag: '-Dtest=',
  }),
  createStaticAdapter({
    id: 'go-test',
    displayName: 'Go testing',
    language: 'go',
    environmentId: 'go-1.23',
    dockerfilePath: 'workers/environments/go/Dockerfile',
    aliases: ['go', 'gotest', 'golang-test', 'testing'],
    discoveryCommand: ['go', 'test', '-list', '.', './...'],
    baseCommand: ['go', 'test', '-json', './...'],
  }),
];

export class FrameworkAdapterRegistry {
  private readonly adapters = new Map<string, FrameworkAdapter>();

  constructor(initialAdapters: readonly FrameworkAdapter[] = BUILTIN_FRAMEWORK_ADAPTERS) {
    for (const adapter of initialAdapters) {
      this.registerAdapter(adapter);
    }
  }

  registerAdapter(adapter: FrameworkAdapter): void {
    const key = normalizeToken(adapter.id);
    if (!key) {
      throw new Error('Framework adapter id must not be empty');
    }
    this.adapters.set(key, adapter);
  }

  listAdapters(): FrameworkAdapter[] {
    return Array.from(this.adapters.values());
  }

  getAdapter(name: string): FrameworkAdapter | undefined {
    const norm = normalizeToken(name);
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
