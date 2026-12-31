import { goTestingAdapter } from './go-testing.adapter';
import { JAVASCRIPT_ADAPTERS } from './javascript';
import { junitAdapter } from './junit.adapter';
import { playwrightAdapter } from './playwright.adapter';
import { PYTHON_ADAPTERS } from './python';
import { testngAdapter } from './testng.adapter';

export * from './adapter.types';
export * from './coverage';
export * from './python';
export * from './javascript';
export { parsePlaywrightOutput, playwrightAdapter } from './playwright.adapter';
export { junitAdapter, parseJunitOutput } from './junit.adapter';
export { parseTestngOutput, testngAdapter } from './testng.adapter';
export { goTestingAdapter, parseGoTestOutput } from './go-testing.adapter';

export const ALL_FRAMEWORK_ADAPTERS = [
  ...PYTHON_ADAPTERS,
  ...JAVASCRIPT_ADAPTERS,
  playwrightAdapter,
  junitAdapter,
  testngAdapter,
  goTestingAdapter,
] as const;
