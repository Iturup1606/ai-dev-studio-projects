const globals = require('globals');

// ESLint 9 flat config. Проект без автоформатирования — только правила
// на возможные баги, стилевых правил нет. Почти всё warn: первый прогон
// не должен быть красным (baseline фиксируем постепенно).
module.exports = [
  {
    ignores: ['node_modules/**']
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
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
      'no-obj-calls': 'warn',
      'no-empty': 'warn',
      'no-fallthrough': 'warn',
      'no-async-promise-executor': 'warn',
      'no-misleading-character-class': 'warn',
      'no-control-regex': 'warn',
      'no-useless-escape': 'warn'
    }
  }
];
