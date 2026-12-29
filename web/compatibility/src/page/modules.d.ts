// The virtual module site/bundle.ts makes at bundle time (site/strings.ts): the app's locales, base locale first.
declare module 'ci:locales' {
	const locales: string[];
	export default locales;
}
