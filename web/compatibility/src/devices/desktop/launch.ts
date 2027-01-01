// What a desktop browser is started for, and with.
import type { Installed } from '../../config/env.ts';
import type { TargetOf } from '../../config/schema.ts';
import type { Settings } from '../device.ts';

export type DesktopTarget =
	TargetOf<'desktop'> | TargetOf<'old'> | TargetOf<'other'> | TargetOf<'sweep'>;

export interface LaunchOptions {
	/** The suite's blank page (`/__ci/blank`): where `reset` and `restart` leave the tab. */
	blank: string;
	/** What provisioning installed; absent: the system's own browser. */
	installed?: Installed;
	/** No window on any screen (local tests). CI runs headful: films and stills see the browser's bars. */
	headless?: boolean;
	/** Where drivers write their logs; absent: no logs. Profiles live in the temp folder. */
	results?: string;
	/** Where WebdriverIO keeps drivers and browsers it fetches. */
	cacheDir: string;
	/** The browser's language. Default `it`. */
	language?: string;
	/** The configuration's settings, which `reset` restores. */
	settings?: Partial<Settings>;
	/** The window's usual size. Default 1280×800. */
	window?: { width: number; height: number };
}
