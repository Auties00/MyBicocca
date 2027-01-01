import type { Area, Deed, Edited, Kind, Recording } from '@mybicocca/lab-server/protocol';
import { whomIn } from '#lib/announcements/audiences.ts';
import { nameIn, type Crowd } from '#lib/people/crowd.ts';

/** Whoever sees any of these sees what was done there. */
export const ACTIVITY_AREAS = [
	'map',
	'people',
	'phones',
	'announcements',
	'support'
] as const satisfies Area[];

const DAY_MS = 86_400_000;

/** What someone did, in words that follow their name. */
export function sentence({ what, to, detail }: Deed, profiles: Crowd['profiles']): string {
	const person = () => nameIn(profiles, to);
	const tags = detail.includes(', ') ? 'the tags' : 'the tag';
	switch (what) {
		case 'made-tag':
			return `made the tag ${to}`;
		case 'changed-tag':
			return `changed the tag ${to}`;
		case 'deleted-tag':
			return `deleted the tag ${to}`;
		case 'gave-tags':
			return `gave ${person()} ${tags} ${detail}`;
		case 'took-tags':
			return `took ${tags} ${detail} from ${person()}`;
		case 'gave-admin':
			return `made ${person()} an admin`;
		case 'took-admin':
			return `removed ${person()} as an admin`;
		case 'linked':
			return `linked ${detail} to ${person()}`;
		case 'unlinked':
			return `made ${detail} a person of its own again, apart from ${person()}`;
		case 'paired':
			return `paired ${to}`;
		case 'removed-device':
			return `removed ${to}`;
		case 'deleted-recording':
			return `deleted the recording “${to}”`;
		case 'announced':
			return `showed “${to}” to ${whomIn(detail)}`;
		case 'changed-announcement':
			return `changed the text of “${to}” for ${whomIn(detail)}`;
		case 'ended-announcement':
			return `stopped showing ${to ? `“${to}”` : 'an announcement'} to ${whomIn(detail)}`;
		case 'looked-up':
			return 'looked up a support code';
	}
}

const KINDS: Record<Kind, readonly [one: string, many: string]> = {
	floor: ['floor', 'floors'],
	beacon: ['beacon', 'beacons'],
	checkpoint: ['checkpoint', 'checkpoints'],
	route: ['route', 'routes'],
	room: ['room', 'rooms'],
	phone: ['test phone', 'test phones'],
	line: ['wall or line', 'walls and lines'],
	area: ['walkable area', 'walkable areas']
};

/** Something for the list of who did what. */
export interface Entry {
	atMs: number;
	by: string;
	about: Deed['area'];
	text: string;
}

/**
 * Everything together, the newest first. One person's changes to a map in a day are one entry, and so
 * are the recordings that one phone sent.
 */
export function entries(
	deeds: readonly Deed[],
	edited: ReadonlyMap<string, readonly Edited[]>,
	profiles: Crowd['profiles'],
	sent: ReadonlyMap<string, readonly Recording[]> = new Map()
): Entry[] {
	const all: Entry[] = deeds.map((d) => ({
		atMs: d.atMs,
		by: d.by,
		about: d.area,
		text: sentence(d, profiles)
	}));
	const list = new Intl.ListFormat('en-GB');
	for (const [building, changes] of edited) {
		const days = Map.groupBy(changes, (c) => `${Math.floor(c.atMs / DAY_MS)} ${c.by}`);
		for (const day of days.values()) {
			const parts = day
				.toSorted((a, b) => b.count - a.count)
				.map(({ kind, count }) => {
					const [one, many] = KINDS[kind];
					return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;
				});
			all.push({
				atMs: Math.max(...day.map((c) => c.atMs)),
				by: day[0].by,
				about: 'map',
				text: `changed ${list.format(parts)} in ${building}`
			});
		}
	}
	for (const [building, recordings] of sent) {
		const days = Map.groupBy(
			recordings,
			(r) => `${Math.floor(r.uploadedAtMs / DAY_MS)} ${r.uploadedBy}`
		);
		for (const day of days.values())
			all.push({
				atMs: Math.max(...day.map((r) => r.uploadedAtMs)),
				by: day[0].uploadedBy,
				about: 'recordings',
				text: `sent ${day.length === 1 ? 'a recording' : `${day.length} recordings`} from ${building}`
			});
	}
	return all.sort((a, b) => b.atMs - a.atMs);
}
