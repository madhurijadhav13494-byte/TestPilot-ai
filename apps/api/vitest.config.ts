import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
  test: {
    globals: true,
    environment: 'node',
    root: './',
    include: ['src/**/*.{spec,test}.ts', 'test/**/*.{spec,test}.ts'],
    restoreMocks: true,
    clearMocks: true,
  },
});
