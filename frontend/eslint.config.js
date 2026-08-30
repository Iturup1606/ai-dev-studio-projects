import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

// ESLint 9 flat config. Проект без автоформатирования — только правила
// на возможные баги, стилевых правил нет. Всё warn, кроме
// react-hooks/rules-of-hooks (error) — baseline фиксируем постепенно.
const vitestGlobals = {
  describe: 'readonly',
  it: 'readonly',
  test: 'readonly',
  expect: 'readonly',
  vi: 'readonly',
  beforeAll: 'readonly',
  beforeEach: 'readonly',
  afterAll: 'readonly',
  afterEach: 'readonly'
};

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'dev-dist/**',
      'test-results/**',
      'playwright-report/**',
      // deprecated import assertion (`assert { type: 'json' }`) — espree её не парсит;
      // снять из ignores при переходе на `with { type: 'json' }` в vite.config.js
      'vite.config.js'
    ]
  },
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true }
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        // define из vite.config.js / vitest.config.js
        __APP_VERSION__: 'readonly'
      }
    },
    plugins: {
      react,
      'react-hooks': reactHooks
    },
    settings: {
      react: { version: 'detect' }
    },
    rules: {
      'no-undef': 'warn',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-redeclare': 'warn',
      'no-dupe-keys': 'warn',
      'no-dupe-args': 'warn',
      'no-duplicate-case': 'warn',
      'no-unreachable': 'warn',
      'no-constant-condition': 'warn',
      'no-self-assign': 'warn',
      'no-func-assign': 'warn',
      'no-empty': 'warn',
      'no-fallthrough': 'warn',
      'no-useless-escape': 'warn',

      'react/jsx-key': 'warn',
      'react/jsx-no-duplicate-props': 'warn',
      'react/jsx-no-undef': 'warn',
      'react/no-children-prop': 'warn',
      'react/no-deprecated': 'warn',
      'react/no-direct-mutation-state': 'warn',
      'react/no-unescaped-entities': 'warn',
      'react/no-unknown-property': 'warn',

      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    // vitest.config.js: globals: true — тесты используют describe/it без импорта
    files: ['src/**/*.test.{js,jsx}'],
    languageOptions: {
      globals: vitestGlobals
    }
  }
];
