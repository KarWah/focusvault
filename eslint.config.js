// ESLint flat config: the Node server (CommonJS), the React UI (ES modules + JSX) and the tests.
const js = require('@eslint/js');
const globals = require('globals');
const react = require('eslint-plugin-react');
const reactHooks = require('eslint-plugin-react-hooks');

module.exports = [
  { ignores: ['dist/**', 'release/**', 'build/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['server/**/*.js', 'electron/**/*.js', 'test/**/*.js', '*.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  {
    files: ['test/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.browser, process: 'readonly' }, // webpack inlines process.env.NODE_ENV
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      'react/prop-types': 'off', // no PropTypes in this codebase
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['public/sw.js'],
    // __PRECACHE_MANIFEST__ is replaced at build time by StaticAndServiceWorkerPlugin (webpack.config.js).
    languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker, __PRECACHE_MANIFEST__: 'readonly' } },
  },
  {
    // server/recurrence.js is shared with the UI (bundled by webpack) but written as CommonJS.
    files: ['server/recurrence.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
  },
];
