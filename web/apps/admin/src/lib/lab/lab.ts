import { createContext } from 'svelte';
import type { Me } from '@mybicocca/lab-server/protocol';
import type { AccountApi, BuildingApi } from '#lib/api.ts';
import type { Crowd } from '#lib/people/crowd.ts';
import type { Editor } from './editor.svelte.ts';
import type { WalkableAreas } from './plan.svelte.ts';
import type { Venue } from './venue.svelte.ts';

/** Everything the web Lab's pages share about the open building. */
export interface Lab {
	building: string;
	/** Opens another building, one of `me.buildings`. */
	choose: (building: string) => void;
	me: Me;
	/** Whether this person's tags allow something. */
	may: Crowd['may'];
	/** True for those who may look at the map but not change it. */
	readonly: boolean;
	api: BuildingApi;
	account: AccountApi;
	venue: Venue;
	editor: Editor;
	walkable: WalkableAreas;
	/** Shows who someone is, by one of their emails. */
	showProfile: (who: string) => void;
}

/** The same people for the parts that aren't only the Lab's. */
export const crowdOf = (lab: Lab): Crowd => ({
	me: lab.me,
	may: lab.may,
	account: lab.account,
	get profiles() {
		return lab.venue.profiles;
	}
});

export const [getLab, setLab] = createContext<() => Lab>();
