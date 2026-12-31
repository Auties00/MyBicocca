import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VideoProgress } from '../../video/progress.ts';

/** What the player gives its stream and the notice's button, and whether the stream failed for good. */
const player = vi.hoisted(() => ({
	fail: undefined as ((error: Error) => void) | undefined,
	retry: undefined as (() => void) | undefined,
	over: false,
	/** The places saved, and whether each makes the lesson watched. */
	places: [] as number[],
	watched: [] as (boolean | undefined)[]
}));

vi.mock('#lib/ui/Button.svelte', () => ({
	default: (_anchor: unknown, props: { onclick: () => void }) => {
		player.retry = props.onclick;
		return {};
	}
}));
vi.mock('#lib/ui/Menu.svelte', () => ({ default: () => ({}) }));
vi.mock('#lib/ui/shortcuts.svelte.ts', () => ({ registerShortcuts: () => undefined }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: {} } }));
vi.mock('#lib/data/query.svelte.ts', () => ({ query: () => ({ data: '1_x' }) }));
vi.mock('../../queries.ts', () => ({ kalturaEntryQuery: () => undefined }));
vi.mock('../../video/completion.ts', () => ({ markWatched: async () => undefined }));
vi.mock('../../video/progress.ts', () => ({
	saveProgress: (_scope: unknown, saved: { position: number; completed?: boolean }) => {
		player.places.push(saved.position);
		player.watched.push(saved.completed);
		return new Promise(() => undefined);
	}
}));
vi.mock('../../video/stream.svelte.ts', () => ({
	loadMaster: async () => ({}),
	thumbnailUrl: () => undefined,
	UnsupportedPlayback: class extends Error {},
	StreamSource: {
		attach: async (
			_video: unknown,
			_master: unknown,
			_entry: string,
			events: { onfail: () => void }
		) => {
			player.fail = events.onfail;
			player.over = false;
			return {
				master: { renditions: [] },
				get over() {
					return player.over;
				},
				broke: () => undefined,
				destroy: () => undefined
			};
		}
	}
}));

/** The `<video>`, which linkedom has not. */
const media = { paused: true, currentTime: 0, duration: 635, playbackRate: 1, muted: false };
const play = vi.fn(async () => void (media.paused = false));
let page: Document;
let shown: object;

beforeEach(() => {
	const dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	page = dom.document as unknown as Document;
	/** Svelte reads the getters of these off the prototype, where linkedom has none. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof (dom.Node as unknown as new () => object);
		}
		get firstChild(): unknown {
			return this.firstChild;
		}
		get nextSibling(): unknown {
			return this.nextSibling;
		}
	}
	class Observer {
		observe() {}
		disconnect() {}
	}
	Object.assign(media, { paused: true, currentTime: 0, playbackRate: 1 });
	for (const name of Object.keys(media) as (keyof typeof media)[])
		Object.defineProperty(dom.HTMLElement.prototype, name, {
			configurable: true,
			get: () => media[name],
			set: (value: never) => (media[name] = value)
		});
	Object.assign(dom.HTMLElement.prototype, { play, pause: () => (media.paused = true) });
	Object.defineProperty(dom.HTMLElement.prototype, 'buffered', {
		configurable: true,
		get: () => ({ length: 0 })
	});
	const globals = {
		window: dom,
		document: page,
		navigator: {},
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		ResizeObserver: Observer,
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => undefined,
		customElements: { get: () => undefined }
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
});
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

const says = (event: string) => {
	page
		.querySelector('video')!
		.dispatchEvent(new (page.defaultView as never as typeof globalThis).Event(event));
};
const notice = () => page.querySelector('[role="alert"]') !== null;
const attached = async () => {
	await vi.waitFor(() => expect(player.fail).toBeDefined());
	await Promise.resolve();
	flushSync();
};
/** The stream begins, from 0 as a new one does. */
const begins = async () => {
	await attached();
	media.currentTime = 0;
	says('loadedmetadata');
	flushSync();
};
const stands = (at: number) => {
	media.currentTime = at;
	says('timeupdate');
};
const fails = () => {
	player.over = true;
	player.fail!(new Error('spoilt'));
	flushSync();
};
const retry = () => {
	player.fail = undefined;
	player.retry!();
	flushSync();
};

async function open(saved?: Partial<VideoProgress>) {
	player.fail = undefined;
	const { default: Player } = await import('./Player.svelte');
	shown = mount(Player, {
		target: page.body,
		props: {
			courseId: 1,
			cmId: 2,
			title: 'Lezione',
			sectionTitle: null,
			courseTitle: 'Corso',
			manual: false,
			completed: false,
			saved: saved as VideoProgress | undefined,
			ready: true,
			onended: () => undefined
		}
	});
	flushSync();
	await begins();
}

it.each([
	['saved elsewhere', { position: 254, completed: false }],
	['once watched to the end', { position: 635, completed: true }]
])('goes on where it stopped when tried again, a lesson %s', async (_, saved) => {
	await open(saved);
	expect(media.currentTime).toBe(saved.completed ? 0 : 254);
	stands(60);
	/* As while hls.js starts the video again. */
	stands(0);
	fails();
	expect(notice()).toBe(true);
	/* The keys still move it behind the notice. */
	stands(70);
	retry();
	await begins();
	expect(notice()).toBe(false);
	expect(media.currentTime).toBe(60);
	/* Failed again before it got anywhere. */
	media.currentTime = 0;
	fails();
	retry();
	await begins();
	expect(media.currentTime).toBe(60);
});

it('saves the place where the stream broke off, for who loads the page again', async () => {
	await open({ position: 254 });
	stands(60);
	/* As while hls.js starts the video again. */
	stands(0);
	player.places = [];
	fails();
	expect(player.places).toEqual([60]);
});

it('saves a jump made while the lesson is paused, once it is made', async () => {
	await open({ position: 254 });
	says('play');
	stands(60);
	player.places = [];
	says('seeked');
	expect(player.places).toEqual([]);
	media.paused = true;
	says('pause');
	player.places = [];
	player.watched = [];
	/* To see how it ends, and back. */
	for (const at of [600, 400]) {
		stands(at);
		says('seeked');
		flushSync();
	}
	expect(player.places).toEqual([600, 400]);
	expect(player.watched).toEqual([false, false]);
});

it('goes on in the first seconds too when tried again there', async () => {
	await open({ position: 254 });
	stands(3);
	fails();
	retry();
	await begins();
	expect(media.currentTime).toBe(3);
});

it('stands still behind the notice, though the video had just been started', async () => {
	await open();
	media.paused = true;
	says('pause');
	flushSync();
	play.mockClear();
	media.paused = false;
	says('play');
	media.paused = true;
	fails();
	expect(play).not.toHaveBeenCalled();
	expect(media.paused).toBe(true);
});

it('begins behind a notice that it is late, not behind one that it failed', async () => {
	await open();
	player.fail!(new Error('late'));
	flushSync();
	expect(notice()).toBe(true);
	says('loadedmetadata');
	flushSync();
	expect(notice()).toBe(false);
	fails();
	says('loadedmetadata');
	flushSync();
	expect(notice()).toBe(true);
});
