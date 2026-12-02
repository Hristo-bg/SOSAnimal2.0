import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const nodeGlobals = Object.fromEntries(
  ['process', 'console', 'require', 'module', '__dirname', 'fetch', 'setTimeout', 'URL', 'Response', 'FormData', 'Blob', 'Buffer', 'AbortSignal'].map((g) => [g, 'readonly'])
);

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**', '**/.expo/**', '**/.venv/**', 'apps/mobile/android/**', 'apps/desktop/release/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true, varsIgnorePattern: '^_', argsIgnorePattern: '^_' }] } },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: nodeGlobals },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  { files: ['apps/*/public/**/*.js'], languageOptions: { globals: { document: 'readonly' } }, rules: { 'no-var': 'off' } },
  {
    files: ['apps/api/**/*.ts', 'packages/shared/**/*.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use crypto.randomBytes() or crypto.randomUUID().' }]
    }
  }
);
