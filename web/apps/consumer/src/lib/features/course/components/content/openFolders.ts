import { createContext } from 'svelte';
import type { SvelteSet } from 'svelte/reactivity';

/** The course page's folders that are open, by their activity's id: their rows open and close them. */
export const [getOpenFolders, setOpenFolders] = createContext<SvelteSet<number>>();
