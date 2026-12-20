// The page's code with type information: ESLint 10 takes the config nearest each file, so this one
// replaces the root's src/page block for files here, with the same rules and the page's tsconfig, so
// that es-x sees types (`list.at(-1)` on a typed array, which it cannot tell from any `.at` call without
// them). Build, strings and test files are Node code and are not checked here (as in the root config).
//
// Residual risk: TypeScript has no DOM library narrower than `dom`, so DOM APIs newer than the targets
// (checkVisibility, popovers) are not caught by types; the page feature-checks those it uses, and the
// bundle check in build.ts scans for the builtins esbuild cannot lower.
import esx from 'eslint-plugin-es-x';
import tseslint from 'typescript-eslint';

export default [
	{
		files: ['**/*.ts'],
		ignores: ['build.ts', 'strings.ts', '**/*.test.ts'],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname }
		},
		...esx.configs['flat/restrict-to-es2021'],
		rules: {
			...esx.configs['flat/restrict-to-es2021'].rules,
			'es-x/no-regexp-lookbehind-assertions': 'error',
			'no-restricted-globals': ['error', { name: 'structuredClone', message: 'Not in Chrome 91' }]
		}
	}
];
