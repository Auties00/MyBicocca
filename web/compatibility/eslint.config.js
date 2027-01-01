// The suite's Node code, linted with typescript-eslint's recommended rules and a few that need types. The page's code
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
			'@typescript-eslint/no-unused-vars': [
				'error',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
			]
		}
	},
	{
		files: ['src/**/*.ts'],
		languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
		rules: {
			// A union gets a new member: every switch over it says what it does with it. A default does not count.
			'@typescript-eslint/switch-exhaustiveness-check': 'error',
			// A promise nobody waits for loses its error, or lets the next scenario start early. node:test waits for
			// its own.
			'@typescript-eslint/no-floating-promises': [
				'error',
				{ allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['after', 'before', 'describe', 'it', 'suite', 'test'] }] }
			],
			'@typescript-eslint/no-misused-promises': 'error',
			'@typescript-eslint/await-thenable': 'error',
			// What is thrown has a stack, a name and a cause.
			'@typescript-eslint/only-throw-error': 'error',
			'@typescript-eslint/prefer-promise-reject-errors': 'error',
			// A class instance spread into an object leaves its methods behind. A string is spread on purpose, by character.
			'@typescript-eslint/no-misused-spread': ['error', { allow: ['string'] }],
			'@typescript-eslint/no-deprecated': 'error'
		}
	},
	{
		// Tests read JSON answers of every shape in their assertions, and reject with what a driver might.
		files: ['src/**/*.test.ts'],
		rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/prefer-promise-reject-errors': 'off' }
	}
];
