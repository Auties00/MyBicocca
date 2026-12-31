/**
 * Whether the session speaks WebDriver BiDi. Firefox from 128 does (its viewport, emulation and
 * screenshots); before 128 it lacks the network events WebdriverIO waits for on every navigation.
 * Chromium is driven through CDP, which every release has, and Safari speaks classic WebDriver.
 */
export function usesBidi(engine: 'chromium' | 'firefox' | 'safari', major?: number): boolean {
	return engine === 'firefox' && (major === undefined || major >= 128);
}
