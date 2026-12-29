import { createContext } from 'svelte';
import type { AccountApi, BuildingApi, Me } from './api.ts';
import type { Editor } from './editor.svelte.ts';
import type { WalkableAreas } from './plan.svelte.ts';
import type { Venue } from './venue.svelte.ts';

/** Everything the web Lab's pages share about the open building. */
export interface Lab {
	building: string;
	/** Opens another building, one of `me.buildings`. */
	choose: (building: string) => void;
	me: Me;
	/** True for viewers, who may look but not change anything. */
	readonly: boolean;
	api: BuildingApi;
	account: AccountApi;
	venue: Venue;
	editor: Editor;
	walkable: WalkableAreas;
	/** Shows who someone is, by one of their emails. */
	showProfile: (who: string) => void;
}

export const [getLab, setLab] = createContext<() => Lab>();
