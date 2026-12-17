import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['coverage/', 'dist/']),
  {
    files: ['**/*.{js,jsx}'],
    plugins: { js },
    extends: ['js/recommended', reactHooks.configs.flat.recommended],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  { files: ['vite.config.js'], languageOptions: { globals: globals.node } },
]);
