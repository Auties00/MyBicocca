import type { Device, Known, Person, Tag } from '@mybicocca/lab-server/protocol';
import {
	ALL_RIGHTS,
	EDITOR_RIGHTS,
	NO_RIGHTS,
	VIEWER_RIGHTS,
	complete,
	may,
	together
} from '@mybicocca/lab-server/rights';
import { ApiError, type AccountApi } from '#lib/api.ts';
import { byLogin, type Crowd } from './crowd.ts';
import type { Site } from './site.svelte.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const face = (skin: string, hair: string, ground: string) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${ground}" d="M0 0h64v64H0z"/><circle cx="32" cy="27" r="16" fill="${hair}"/><circle cx="32" cy="31" r="12" fill="${skin}"/><path fill="${hair}" d="M10 64a22 18 0 0 1 44 0z"/></svg>`
	)}`;

/** Drawn faces, by the hash that stands for each. */
const DRAWN: Record<string, string> = {
	ada: face('#e8b48f', '#3b2314', '#cfe3d4'),
	grace: face('#a8714b', '#1b1512', '#f0d9a8')
};

export const DEMO_PROFILES: Known[] = [
	{ email: 'editor@example.org', name: 'Edith', picture: null, logins: ['editor@example.org'] },
	{
		email: 'ada@example.org',
		name: 'Ada',
		picture: 'ada',
		logins: ['ada@example.org', 'ada@home.example']
	},
	{ email: 'grace@example.org', name: 'Grace', picture: 'grace', logins: ['grace@example.org'] },
	{
		email: 'someone.with.a.very.long.address@example.org',
		name: null,
		picture: null,
		logins: ['someone.with.a.very.long.address@example.org']
	}
];

export const DEMO_TAGS: Tag[] = [
	{ id: 'editor', name: 'Editor', hue: 28, rights: EDITOR_RIGHTS },
	{ id: 'viewer', name: 'Viewer', hue: 232, rights: VIEWER_RIGHTS },
	{
		id: 'walks',
		name: 'Walks',
		hue: 158,
		rights: complete({ ...NO_RIGHTS, recordings: 'edit', phones: 'view' })
	},
	{
		id: 'app',
		name: 'App team',
		hue: 268,
		rights: { ...NO_RIGHTS, insights: 'view', support: 'view', pulls: 'view' }
	}
];

const HELD = [['editor'], ['viewer', 'walks', 'app'], ['viewer'], []];

const person = (known: Known, ids: readonly string[], all: readonly Tag[]): Person => {
	const tags = all.filter((t) => ids.includes(t.id));
	return {
		...known,
		tags: tags.map((t) => t.id),
		rights: together(tags.map((t) => t.rights)),
		admin: false,
		fixed: false,
		cameAtMs: null,
		seenAtMs: Date.now()
	};
};

const ADMIN = { admin: true, rights: ALL_RIGHTS };

/** The first one is whoever looks at the preview, an admin or with only the tag "Editor". */
export const demoMembers = (admin = true): Person[] =>
	DEMO_PROFILES.map((p, i) => ({
		...person(p, HELD[i], DEMO_TAGS),
		...(i === 0 && admin ? { ...ADMIN, fixed: true } : i === 2 ? ADMIN : {}),
		cameAtMs: i === 3 ? Date.now() - 2 * DAY : null,
		seenAtMs: Date.now() - i * 1.3 * DAY
	}));

interface DemoAccount {
	/** Everyone who ever signed in. */
	members?: Person[];
	tags?: Tag[];
	devices?: Device[];
	/** Hears of every change. */
	changed?: () => void;
}

/** The people, tags and devices of an invented server, kept in memory. */
export function demoAccount({
	members = demoMembers(),
	tags = DEMO_TAGS,
	devices = [],
	changed
}: DemoAccount = {}): AccountApi {
	const pictures = new Map(Object.entries(DRAWN));
	const soon = () => new Promise((done) => setTimeout(done, 300));
	const again = (p: Person, ids: readonly string[] = p.tags): Person => {
		const { tags: held, rights } = person(p, ids, tags);
		return { ...p, tags: held, rights: p.admin ? ALL_RIGHTS : rights };
	};
	return {
		devices: () => Promise.resolve(devices),
		removeDevice: async (id) => {
			await soon();
			devices = devices.filter((d) => d.id !== id);
		},
		people: () => Promise.resolve(members),
		profiles: () =>
			Promise.resolve(
				members.map(({ email, name, picture, logins }) => ({ email, name, picture, logins }))
			),
		pictureUrl: (sha) => pictures.get(sha) ?? '',
		tags: () => Promise.resolve(tags),
		saveTag: async (tag) => {
			await soon();
			if (tags.some((t) => t.id !== tag.id && t.name === tag.name))
				throw new ApiError(409, 'another tag has that name');
			tags = tags.some((t) => t.id === tag.id)
				? tags.map((t) => (t.id === tag.id ? tag : t))
				: [...tags, tag];
			members = members.map((p) => again(p));
			changed?.();
		},
		deleteTag: async (id) => {
			await soon();
			tags = tags.filter((t) => t.id !== id);
			members = members.map((p) => again(p));
			changed?.();
		},
		arrange: async ({ order, tags: given }) => {
			await soon();
			const place = (p: Person) => (order.indexOf(p.email) + 1 || Infinity) - 1;
			members = members.map((p) => {
				const { admin = p.admin, tags: ids } = given.find((g) => g.email === p.email) ?? {};
				return again({ ...p, admin }, ids);
			});
			if (order.length > 0) members = members.toSorted((a, b) => place(a) - place(b));
			changed?.();
		},
		saveProfile: async (profile) => {
			await soon();
			members = members.map((p) => (p.email === profile.email ? { ...p, ...profile } : p));
			changed?.();
		},
		link: async (email, to) => {
			await soon();
			const from = members.find((p) => p.logins.includes(email))!;
			members = to
				? members
						.filter((p) => p !== from)
						.map((p) =>
							p.email === to
								? again(
										{
											...p,
											name: p.name ?? from.name,
											picture: p.picture ?? from.picture,
											admin: p.admin || from.admin,
											logins: [...p.logins, ...from.logins]
										},
										[...p.tags, ...from.tags]
									)
								: p
						)
				: [
						...members.map((p) =>
							p === from ? { ...p, logins: p.logins.filter((l) => l !== email) } : p
						),
						again({ ...from, email, name: null, picture: null, logins: [email] }, ['viewer'])
					];
			changed?.();
		},
		putPicture: (sha, picture) => {
			pictures.set(sha, URL.createObjectURL(picture));
			return Promise.resolve();
		},
		linkedPicture: async (url) => {
			await soon();
			if (!url.includes('ada')) throw new ApiError(422, 'that address has no picture');
			return (await fetch(DRAWN.ada)).blob();
		},
		/** Some seconds later an invented phone uses it. */
		pairingCode: () => {
			const now = Date.now();
			const phone = { id: `c${now}`, name: 'Phone C', model: 'SM-S918B', seenAtMs: now };
			setTimeout(() => {
				devices = [
					{ ...phone, pairedBy: 'editor@example.org', pairedAtMs: Date.now() },
					...devices
				];
			}, 9000);
			return Promise.resolve({ code: 'K7QMW3XH', endsAtMs: now + 10 * MINUTE });
		}
	};
}

/** Who looks at a preview, with the given rights. */
export const demoMe = (rights = ALL_RIGHTS) => ({
	kind: 'person' as const,
	id: 'editor@example.org',
	name: 'editor@example.org',
	rights,
	buildings: ['Demo'],
	person: { ...demoMembers(rights === ALL_RIGHTS)[0], rights },
	tags: DEMO_TAGS.slice(0, 1)
});

/** The invented people, for previews outside the Lab. */
export function demoCrowd(rights = ALL_RIGHTS, options: DemoAccount = {}): Crowd {
	const me = demoMe(rights);
	return {
		me,
		may: (area, level) => may(rights, area, level),
		account: demoAccount({ members: demoMembers(rights === ALL_RIGHTS), ...options }),
		profiles: byLogin(options.members ?? DEMO_PROFILES)
	};
}

/** The same for whole pages. */
export const demoSite = (rights = ALL_RIGHTS, options: DemoAccount = {}): Site => ({
	...demoCrowd(rights, options),
	present: [
		{ kind: 'person', id: 'ada@example.org', name: 'ada@example.org', at: null },
		{ kind: 'device', id: 'a', name: 'Phone A', at: null }
	],
	refresh: () => Promise.resolve()
});
