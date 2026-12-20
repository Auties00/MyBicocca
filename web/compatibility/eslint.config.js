// The suite's Node code, linted with typescript-eslint's recommended rules. The page's code
// (src/page) runs in the oldest supported browsers: ESLint takes the config nearest each file, and
// src/page/eslint.config.js lints it with es-x and type information.
import tseslint from 'typescript-eslint';

export default [
	{ ignores: ['src/page/**'] },
	...tseslint.configs.recommended.map((config) => ({ ...config, files: ['src/**/*.ts'] })),
	{
		files: ['src/**/*.ts'],
		rules: {
			// A leading underscore names a parameter an interface requires and this implementation ignores.
			'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]
		}
	},
	{
		// Tests read JSON answers of every shape in their assertions.
		files: ['src/**/*.test.ts'],
		rules: { '@typescript-eslint/no-explicit-any': 'off' }
	}
];
