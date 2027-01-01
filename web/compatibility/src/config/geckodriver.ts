// Which geckodriver drives which Firefox, on desktop and on Android alike: one rule, so that the next
// geckodriver is adopted in one place (its pins: devices/desktop/releases.lock.json, devices/android/pins.ts).

/** The geckodriver that supports a Firefox release: 0.33 below 115, 0.35 below 128, 0.37 from it on. */
export function geckodriverFor(major: number): '0.33.0' | '0.35.0' | '0.37.1' {
	if (major < 115) return '0.33.0';
	return major < 128 ? '0.35.0' : '0.37.1';
}
