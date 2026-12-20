// The page's code runs in Chrome 91, Firefox 115 and Safari 15.5 after esbuild lowers its syntax.
// esbuild cannot add builtins or regular expression features those browsers lack. Three nets, each
// for what the others miss:
// - es-x keeps to ES2021 (Chrome 91 has no Array.prototype.at, Object.hasOwn);
// - Safari 15.5 has no lookbehind in regular expressions (16.4), and neither has structuredClone in
//   Chrome 91: both forbidden by name below;
// - src/page/tsconfig.json's ES2021 library makes tsc reject later builtins on typed values (`.at`
//   on an array, through optional chaining too), which es-x cannot see without types.
import esx from 'eslint-plugin-es-x';
import tseslint from 'typescript-eslint';

export default [
	{
		files: ['src/page/**/*.ts'],
		ignores: ['src/page/build.ts', 'src/page/**/*.test.ts'],
		languageOptions: { parser: tseslint.parser },
		...esx.configs['flat/restrict-to-es2021'],
		rules: {
			...esx.configs['flat/restrict-to-es2021'].rules,
			'es-x/no-regexp-lookbehind-assertions': 'error',
			'no-restricted-globals': ['error', { name: 'structuredClone', message: 'Not in Chrome 91' }]
		}
	}
];
