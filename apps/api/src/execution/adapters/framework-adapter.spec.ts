import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FRAMEWORK_ADAPTERS,
  FrameworkAdapterRegistry,
  type FrameworkAdapter,
} from './framework-adapter.registry';

describe('FrameworkAdapterRegistry', () => {
  it('registers all 8 required framework adapters', () => {
    const registry = new FrameworkAdapterRegistry();
    const ids = registry.listAdapters().map((a) => a.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        'pytest',
        'unittest',
        'jest',
        'vitest',
        'playwright',
        'junit',
        'testng',
        'go-test',
      ]),
    );
    expect(BUILTIN_FRAMEWORK_ADAPTERS).toHaveLength(8);
  });

  it('resolves each framework by name and alias to the isolated worker environment', () => {
    const registry = new FrameworkAdapterRegistry();

    expect(registry.resolveAdapter('python', 'pytest').environmentId).toBe('python-3.12');
    expect(registry.resolveAdapter('python', 'unittest').id).toBe('unittest');
    expect(registry.resolveAdapter('typescript', 'jest').environmentId).toBe('node-22');
    expect(registry.resolveAdapter('typescript', 'vitest').id).toBe('vitest');
    expect(registry.resolveAdapter('javascript', 'playwright').id).toBe('playwright');
    expect(registry.resolveAdapter('java', 'junit5').id).toBe('junit');
    expect(registry.resolveAdapter('java', 'testng').environmentId).toBe('java-21');
    expect(registry.resolveAdapter('go', 'go test').id).toBe('go-test');
  });

  it('builds discovery and run commands with test targets', () => {
    const registry = new FrameworkAdapterRegistry();

    expect(registry.getAdapter('pytest')?.discoveryCommand).toEqual([
      'pytest',
      '--collect-only',
      '-q',
    ]);
    expect(registry.getAdapter('pytest')?.buildRunCommand(['tests/test_auth.py'])).toEqual([
      'pytest',
      '-q',
      'tests/test_auth.py',
    ]);
    expect(registry.getAdapter('testng')?.buildRunCommand(['AuthTest'])).toEqual([
      'mvn',
      '-q',
      'test',
      '-Dgroups=testng',
      '-Dtest=AuthTest',
    ]);
  });

  it('allows plugging in a custom framework adapter without engine changes', () => {
    const registry = new FrameworkAdapterRegistry();
    const customAdapter: FrameworkAdapter = {
      id: 'rspec',
      displayName: 'RSpec',
      language: 'ruby',
      environmentId: 'node-22',
      dockerfilePath: 'workers/environments/ruby/Dockerfile',
      aliases: ['ruby-rspec'],
      discoveryCommand: ['bundle', 'exec', 'rspec', '--dry-run'],
      buildRunCommand: (targets) => ['bundle', 'exec', 'rspec', ...targets],
      matches: (hint) => hint === 'rspec' || hint === 'ruby-rspec',
    };

    registry.registerAdapter(customAdapter);

    const resolved = registry.resolveAdapter('ruby', 'ruby-rspec');
    expect(resolved.id).toBe('rspec');
    expect(resolved.buildRunCommand(['spec/auth_spec.rb'])).toEqual([
      'bundle',
      'exec',
      'rspec',
      'spec/auth_spec.rb',
    ]);
  });
});
