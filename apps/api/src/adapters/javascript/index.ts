import { jestAdapter } from './jest.adapter';
import { vitestAdapter } from './vitest.adapter';

export { jestAdapter, parseJestOutput } from './jest.adapter';
export { parseVitestOutput, vitestAdapter } from './vitest.adapter';

export const JAVASCRIPT_ADAPTERS = [jestAdapter, vitestAdapter] as const;
