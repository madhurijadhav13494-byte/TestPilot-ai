import { pytestAdapter } from './pytest.adapter';
import { unittestAdapter } from './unittest.adapter';

export { parsePytestOutput, pytestAdapter } from './pytest.adapter';
export { parseUnittestOutput, unittestAdapter } from './unittest.adapter';

export const PYTHON_ADAPTERS = [pytestAdapter, unittestAdapter] as const;
