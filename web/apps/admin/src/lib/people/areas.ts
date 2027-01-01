import type { Area, Level, Rights } from '@mybicocca/lab-server/protocol';
import { AREAS, LEVELS, VIEW_ONLY } from '@mybicocca/lab-server/rights';

export const LEVEL_NAMES: Record<Level, string> = { none: 'None', view: 'View', edit: 'Edit' };

/** What each area is called, and what someone may do there with each level. */
export const AREA_TEXTS: Record<Area, { name: string; levels: Partial<Record<Level, string>> }> = {
	map: {
		name: 'Lab map',
		levels: {
			none: "Can't open the Lab",
			view: 'Sees the plan with its beacons and checkpoints, and who is there',
			edit: 'Changes the plan, the beacons and the checkpoints'
		}
	},
	recordings: {
		name: 'Recordings',
		levels: {
			none: "Doesn't see them",
			view: 'Sees the list of walks',
			edit: 'Downloads and deletes walks'
		}
	},
	phones: {
		name: 'Phones',
		levels: {
			none: "Doesn't see them",
			view: 'Sees which phones and computers are paired',
			edit: 'Pairs and removes them. A paired phone changes the map and sends walks, so this needs both'
		}
	},
	insights: {
		name: 'App',
		levels: {
			none: "Doesn't see how the app does",
			view: "Sees how the university's services answer, what crashes and how much the app is used"
		}
	},
	support: {
		name: 'Support',
		levels: {
			none: "Can't look up support codes",
			view: 'Sees what one app did before a problem, if someone gave its support code'
		}
	},
	announcements: {
		name: 'Announcements',
		levels: {
			none: "Doesn't see them",
			view: 'Sees what the apps show to everyone, or only to some phones',
			edit: 'Shows a message to everyone with the Android or web app, or only to some phones'
		}
	},
	pulls: {
		name: 'PRs',
		levels: {
			none: "Doesn't see them",
			view: 'Sees the pull requests with their checks and previews, and the links to other services'
		}
	},
	people: {
		name: 'People',
		levels: {
			none: "Doesn't see who else comes here",
			view: 'Sees everyone and what their tags allow',
			edit: 'Changes names, logins and tags, but gives nobody more than they may do themselves'
		}
	}
};

export const levelsOf = (area: Area): Level[] =>
	LEVELS.filter((level) => level !== 'edit' || !VIEW_ONLY.includes(area));

/** "Lab map: edit, People: view", or "Nothing". */
export const summary = (rights: Rights): string =>
	AREAS.filter((area) => rights[area] !== 'none')
		.map((area) => `${AREA_TEXTS[area].name}: ${LEVEL_NAMES[rights[area]].toLowerCase()}`)
		.join(', ') || 'Nothing';
