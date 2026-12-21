import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const plugins = [swc.vite({ module: { type: 'es6' }, jsc: { target: 'es2023', parser: { syntax: 'typescript', decorators: true }, transform: { legacyDecorator: true, decoratorMetadata: true } } })];

export default defineConfig({
  test: {
    projects: [
      { plugins, test: { name: 'unit', include: ['src/**/*.spec.ts'], env: { DATABASE_URL: 'postgresql://unused', JWT_SECRET: 'unit-test-secret-that-is-long-enough', ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') } } },
      { plugins, test: { name: 'integration', include: ['test/**/*.int.ts'], globalSetup: ['test/global-setup.ts'], setupFiles: ['test/setup.ts'], testTimeout: 20_000, hookTimeout: 60_000 } },
    ],
  },
});
