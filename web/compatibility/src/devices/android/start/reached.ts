import type { DriverServer } from '../drivers.ts';
import type { ProbeChannel, WebDriverChannel } from '../page.ts';

/** WebDriver's handles: the tab the device drives, and the one the driver is on now, where that is known. */
export interface Handles {
	main?: string;
	current?: string;
}

/** A WebDriver session outside Appium, with its driver process. */
export interface Driver {
	browser: WebdriverIO.Browser;
	server: DriverServer;
	name: 'geckodriver' | 'chromedriver';
}

/** How the browser's page is reached, and what is known of it there, from the moment it is until the sessions end. */
export type Reached =
	/** In a session outside Appium: geckodriver's for Firefox, chromedriver's for a socket Appium does not list. */
	| { by: 'webdriver'; channel: WebDriverChannel; tabs: Handles; driver: Driver }
	/** In Appium's web context; `in`: the context its session is in now. */
	| { by: 'appium'; channel: WebDriverChannel; tabs: Handles; context: string; in: 'web' | 'native' }
	| { by: 'probe'; channel: ProbeChannel };
