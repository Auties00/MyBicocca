// The virtual module build.ts makes at bundle time (strings.ts): the app's locales, base locale first.
declare module 'ci:locales' {
	const locales: string[];
	export default locales;
}
