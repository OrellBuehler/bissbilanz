import { mergeConfig } from 'vitest/config';
import base from './vitest.config';

const needsBunRuntime = ['tests/api/auth-local.test.ts', 'tests/server/local-auth.test.ts'];

export default mergeConfig(base, { test: { exclude: needsBunRuntime } });
