// The page's code runs in Chrome 91, Firefox 115 and Safari 15.5 after esbuild lowers its syntax.
// esbuild cannot add builtins those browsers lack (Array.prototype.at, Object.hasOwn,
// structuredClone): es-x keeps the page's code to what Chrome 91, the oldest, has (ES2021).
import esx from 'eslint-plugin-es-x';
import tseslint from 'typescript-eslint';

export default [
	{
		files: ['src/page/**/*.ts'],
		ignores: ['src/page/build.ts', 'src/page/**/*.test.ts'],
		languageOptions: { parser: tseslint.parser },
		...esx.configs['flat/restrict-to-es2021']
	}
];
