// Pins that the matrix and provisioning both read. Devices may import config, never the reverse, so
// they are kept here; the weekly pins job (cli/pins.ts) moves them.

/**
 * The current Firefox for Android major. Mozilla ships Android and desktop releases together, so it can
 * be newer than the snapshot month's desktop stable when the snapshot is older.
 */
export const FIREFOX_CURRENT = '162';
/** The current Samsung Internet major. */
export const SAMSUNG_CURRENT = '31';
/** Appium's UiAutomator2 driver, for the Android jobs (Appium itself is devices/ios/versions.ts' PINS.appium). */
export const UIAUTOMATOR2 = '10.8.7';
