import { createContext } from 'svelte';
import { panesSplit } from '#lib/ui/media.ts';

/** What the settings layout tells its pages. */
export interface SettingsLayout {
	/** Whether the list of settings stands beside the section; undefined before the first layout. */
	readonly twoPanes: boolean | undefined;
}

export const [getSettingsLayout, setSettingsLayout] = createContext<SettingsLayout>();

/**
 * Every window this wide shows two panes (the layout splits from 960 px of content), so /settings
 * goes straight to the first section before anything renders; narrower ones learn it from the layout.
 * Not where the panes never split: the list would be out of reach, its page going on by itself.
 */
export function alwaysTwoPanes(): boolean {
	return panesSplit && matchMedia('(min-width: 1280px)').matches;
}
