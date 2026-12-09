const js = require('@eslint/js');
const globals = require('globals');
const security = require('eslint-plugin-security');
const jest = require('eslint-plugin-jest');

module.exports = [
  {
    ignores: ['node_modules/**', 'coverage/**', 'test/integration/.test-database.json']
  },
  js.configs.recommended,
  security.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node }
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none' }]
    }
  },
  {
    files: ['test/unit/**/*.js', 'test/integration/**/*.js', 'test/security/**/*.js', 'test/reliability/**/*.js'],
    ...jest.configs['flat/recommended'],
    languageOptions: {
      globals: { ...globals.node, ...globals.jest }
    }
  },
  {
    files: ['cypress/**/*.js', 'cypress.config.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.mocha, cy: 'readonly', Cypress: 'readonly', expect: 'readonly' }
    }
  },
  {
    files: ['cypress/support/e2e.js'],
    languageOptions: {
      sourceType: 'module'
    }
  }
];
