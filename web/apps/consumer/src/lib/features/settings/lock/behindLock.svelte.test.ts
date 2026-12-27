import { flushSync } from 'svelte';
import { beforeEach, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ lock: {} as unknown, session: {} as unknown }));
vi.mock('./appLock.svelte.ts', () => ({
	get appLock() {
		return app.lock;
	}
}));
vi.mock('#lib/data/session.svelte.ts', () => ({
	get session() {
		return app.session;
	}
}));

/** Told of a changed title, as the page's own observer is: by hand. */
let titleChanged = () => {};
const page = {
	title: '',
	head: {},
	body: { style: { display: '' } },
	documentElement: new EventTarget()
};
/** Runs what waits for the next drawing. */
let frames: (() => void)[] = [];
const draw = () => frames.splice(0).forEach((then) => then());
vi.stubGlobal('requestAnimationFrame', (then: () => void) => frames.push(then));
vi.stubGlobal('document', page);
vi.stubGlobal(
	'MutationObserver',
	class {
		constructor(told: () => void) {
			titleChanged = told;
		}
		observe() {}
		disconnect() {}
	}
);

const { curtain } = await import('#lib/ui/curtain.svelte.ts');
const { toast } = await import('#lib/ui/toast.svelte.ts');
const { hidePage, keepBehindLock, neverOpen, onceClosed } = await import('./behindLock.svelte.ts');

const shown = () => toast.items.map((item) => item.message);
const unsaved = (message: string) =>
	toast.show({ message, tone: 'warning', afterLock: 'same-account' });

let lock: { locked: boolean; onlock?: () => void };
let session: { activeId: string | null };
/** Takes the lock screen off the page, as signing out does. */
let leave: () => void;

function change(what: () => void) {
	what();
	flushSync();
}

beforeEach(() => {
	toast.items = [];
	toast.announcement = '';
	frames = [];
	const lockState = $state<typeof lock>({ locked: false });
	const sessionState = $state<{ activeId: string | null }>({ activeId: 'giulia' });
	app.lock = lock = lockState;
	app.session = session = sessionState;
	leave = $effect.root(keepBehindLock);
	flushSync();
	return () => leave();
});

it('keeps the keys from the page behind the lock, and only then', () => {
	const goesOn = () => {
		const event = new Event('keydown', { bubbles: true });
		page.documentElement.dispatchEvent(event);
		return !event.cancelBubble;
	};
	expect(goesOn()).toBe(true);
	change(() => (lock.locked = true));
	expect(goesOn()).toBe(false);
	change(() => (lock.locked = false));
	expect(goesOn()).toBe(true);
	change(() => (lock.locked = true));
	leave();
	expect(goesOn()).toBe(true);
});

it('takes the messages away as the app is locked, and their words with them', () => {
	toast.show({ message: 'Accedi di nuovo per usare Giulia', duration: 0 });
	change(() => (lock.locked = true));
	expect(shown()).toEqual([]);
	expect(toast.announcement).toBe('');
	expect(curtain.down).toBe(true);
});

it("puts the app's name in the page's title, whatever the page sets, until the PIN", () => {
	page.title = 'Analisi · Esiti';
	change(() => (lock.locked = true));
	expect(page.title).not.toContain('Analisi');
	page.title = 'Fisica · Esiti';
	titleChanged();
	expect(page.title).not.toContain('Fisica');
	change(() => (lock.locked = false));
	expect(page.title).toBe('Fisica · Esiti');
});

it('neither shows nor says one that comes while the app is locked', () => {
	change(() => (lock.locked = true));
	unsaved('Non salvato');
	toast.show({ message: 'Ultimo minuto' });
	flushSync();
	expect(shown()).toEqual([]);
	expect(toast.announcement).toBe('');
});

it('shows what still matters after the PIN, and says it', () => {
	toast.show({ message: 'Copiato' });
	unsaved('Non salvato');
	change(() => (lock.locked = true));
	toast.show({ message: 'Ultimo minuto' });
	unsaved('Nemmeno questo');
	toast.dismiss(unsaved('Visto altrove'));
	change(() => (lock.locked = false));
	expect(shown()).toEqual(['Nemmeno questo', 'Non salvato']);
	expect(toast.announcement).toBe('Nemmeno questo');
	expect(curtain.down).toBe(false);
	toast.show({ message: 'Copiato' });
	expect(shown()).toHaveLength(3);
});

it('drops them when another account is in use after it, or was meanwhile', () => {
	for (const last of ['marco', 'giulia']) {
		unsaved('Non salvato');
		change(() => (lock.locked = true));
		change(() => (session.activeId = 'marco'));
		change(() => (session.activeId = last));
		change(() => (lock.locked = false));
		expect(shown()).toEqual([]);
	}
});

it('shows the lock screen also when something else of the app fails at that moment', async () => {
	let other = $state(false);
	const elsewhere = $effect.root(() => {
		$effect(() => {
			if (other) throw new Error('elsewhere');
		});
	});
	flushSync();
	const open = vi.fn();
	queueMicrotask(() => (other = true));
	await expect(onceClosed(open)).rejects.toThrow('elsewhere');
	expect(open).toHaveBeenCalledOnce();
	elsewhere();
});

it('tries again to show the lock screen, and hides the page while it cannot be shown', () => {
	let covered = false;
	const open = vi.fn(() => {
		covered = true;
	});
	let look = () => {};
	const gone = $effect.root(() => {
		look = neverOpen(() => covered, open);
	});
	flushSync();
	look();
	draw();
	expect(open).not.toHaveBeenCalled();

	lock.locked = true;
	lock.onlock?.();
	draw();
	expect(open).toHaveBeenCalledOnce();
	expect(page.body.style.display).toBe('');

	covered = false;
	open.mockImplementation(() => {
		throw new Error('not shown');
	});
	look();
	expect(() => draw()).toThrow('not shown');
	expect(page.body.style.display).toBe('none');
	hidePage(false);
	expect(page.body.style.display).toBe('');
	gone();
});

it('leaves the page to the lock screen that took the place of one gone as the app locked', () => {
	const never = vi.fn();
	const first = $effect.root(() => void neverOpen(() => false, never));
	flushSync();
	lock.locked = true;
	lock.onlock?.();
	const second = $effect.root(() => void neverOpen(() => true, never));
	flushSync();
	first();
	draw();
	expect(never).not.toHaveBeenCalled();
	expect(page.body.style.display).toBe('');
	expect(lock.onlock).toBeDefined();
	second();
	expect(lock.onlock).toBeUndefined();
});

it('drops them on signing out from the lock screen, but not what is left in the browser', () => {
	page.title = 'Analisi · Esiti';
	unsaved('Non salvato');
	change(() => (lock.locked = true));
	toast.show({ message: 'Alcuni dati restano', afterLock: 'anyone' });
	const covered = page.title;
	leave();
	expect(page.title).toBe(covered);
	expect(shown()).toEqual(['Alcuni dati restano']);
	expect(curtain.down).toBe(false);
});
