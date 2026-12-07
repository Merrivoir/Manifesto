import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import reactPlugin from 'eslint-plugin-react'

export default [
  { ignores: ['dist'] },
  {
    files: ['**/*.{js,jsx}'],
    plugins: {
      'react': reactPlugin,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    languageOptions: {
      ecmaVersion: 'latest',
      globals: {
        ...globals.browser,
        ...globals.node // Чтобы не ругался на process.env и module
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    settings: {
      react: { version: 'detect' }, // Автоопределение версии React
    },
    rules: {
      ...js.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      ...reactPlugin.configs.recommended.rules,
      
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // 🔥 ЖЕСТКИЕ ПРАВИЛА КАК В TS
      // Запрет использования без импорта/объявления
      'no-undef': 'warn', 
      
      // Запрет импорта без использования (убрали varsIgnorePattern!)
      'no-unused-vars': 'warn',

      // Переводим строгое правило вызова setState внутри useEffect в варнинги
      // (или поставьте 'off', чтобы полностью отключить)
      'react-hooks/set-state-in-effect': 'error', // Это правило не отключаем, так как оно важно для предотвращения бесконечных циклов рендеринга
      
      // На всякий случай, если ругается стандартный плагин хуков:
      'react-hooks/exhaustive-deps': 'warn',

      // Отключаем старые правила React (для React 17+)
      'react/react-in-jsx-scope': 'off',
      'react/jsx-uses-react': 'off',
      'react/prop-types': 'off', // Если не используете PropTypes
    },
  },
]