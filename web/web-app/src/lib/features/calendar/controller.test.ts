import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent } from './model.ts';

/*
 * The controller's flags for an open event, over a fake CalendarData and URL. Vitest runs Svelte's
 * server build, where a derived is worked out again on each read.
 */

const hiddenLesson = {
	id: 'lesson_1',
	source: 'lesson',
	date: '2026-12-04',
	start: 600,
	end: 720,
	title: 'BASI DI DATI',
	cancelled: false
} as CalendarEvent;

const nav = { view: 'week', date: '2026-12-04', eventId: null as string | null };
const size = { current: 'expanded' as string };
const data = {
	all: [hiddenLesson],
	events: [] as CalendarEvent[],
	byDay: new Map(),
	settled: true,
	failed: false,
	hydrated: true,
	complete: true,
	catalog: { hidden: new Set<string>() },
	find(id: string) {
		return this.all.find((event) => event.id === id);
	},
	shows: (event: CalendarEvent) => event.id !== hiddenLesson.id
};

vi.mock('svelte', async (actual) => ({ ...(await actual<object>()), onDestroy: () => {} }));
vi.mock('./data.svelte.ts', () => ({ CalendarData: class {} }));
vi.mock('./nav.svelte.ts', () => ({ CalendarNav: class {} }));
vi.mock('./eventCourses.svelte.ts', () => ({ EventCourses: class {} }));
vi.mock('./clock.svelte.ts', () => ({
	clock: { now: { date: '2026-12-04', minutes: 600 } }
}));
vi.mock('#lib/ui/media.ts', () => ({ sizeClass: size }));
vi.mock('#lib/ui/platform.ts', () => ({
	isTypingTarget: (target: { typing?: boolean } | null) => target?.typing === true
}));
vi.mock('#lib/features/calendars/events.svelte.ts', () => ({
	EventActions: class {
		create = vi.fn();
	}
}));
vi.mock('#lib/features/calendars/manager.svelte.ts', () => ({
	CalendarsManager: class {
		open = false;
		showList = vi.fn(() => {
			this.open = true;
		});
	}
}));

const { CalendarController } = await import('./controller.svelte.ts');

function controller() {
	const ctl = new CalendarController();
	Object.defineProperty(ctl, 'nav', { value: nav });
	Object.defineProperty(ctl, 'data', { value: data });
	return ctl;
}

afterEach(() => {
	nav.view = 'week';
	nav.eventId = null;
	size.current = 'expanded';
	data.all = [hiddenLesson];
	data.complete = true;
	data.catalog.hidden = new Set();
});

function key(target: EventTarget, name: string): KeyboardEvent {
	const event = { key: name, target, defaultPrevented: false, preventDefault: vi.fn() };
	return event as unknown as KeyboardEvent;
}

describe('CalendarController', () => {
	it('opens an event of a hidden calendar instead of calling it gone', () => {
		nav.eventId = 'lesson_1';
		const ctl = controller();
		expect(ctl.selected?.id).toBe('lesson_1');
		expect(ctl.missing).toBe(false);
		expect(ctl.hiddenSelected).toBe(true);
	});

	it('shows it in a dialog where a popover would have no card to anchor to', () => {
		nav.eventId = 'lesson_1';
		const ctl = controller();
		expect(ctl.anchored).toBe(true);
		expect(ctl.overlaid).toBe(true);

		data.all = [{ ...hiddenLesson, id: 'lesson_2' }];
		nav.eventId = 'lesson_2';
		data.shows = () => true;
		expect(ctl.overlaid).toBe(false);
		data.shows = (event) => event.id !== hiddenLesson.id;
	});

	it('calls an event gone only once the user calendars are read too', () => {
		nav.eventId = 'user_5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b_20261204';
		data.complete = false;
		const ctl = controller();
		expect(ctl.missing).toBe(false);
		data.complete = true;
		expect(ctl.missing).toBe(true);
	});

	it('keeps sheets on phones whatever the calendar', () => {
		size.current = 'compact';
		const ctl = controller();
		expect(ctl.overlaid).toBe(true);
	});

	it('lights the Calendari button while a calendar is hidden', () => {
		const ctl = controller();
		expect(ctl.anyHidden).toBe(false);
		data.catalog.hidden = new Set(['system:lesson']);
		expect(ctl.anyHidden).toBe(true);
	});

	it('opens the calendars on c, not while typing', () => {
		vi.stubGlobal('document', { querySelector: () => null });
		vi.stubGlobal('Element', class {});
		try {
			const ctl = controller();
			ctl.keydown(key({ typing: true } as unknown as EventTarget, 'c'));
			expect(ctl.calendars.open).toBe(false);
			const event = key({} as EventTarget, 'c');
			ctl.keydown(event);
			expect(ctl.calendars.open).toBe(true);
			expect(event.preventDefault).toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('starts a new event on the day on screen on n', () => {
		vi.stubGlobal('document', { querySelector: () => null });
		vi.stubGlobal('Element', class {});
		try {
			const ctl = controller();
			ctl.keydown(key({ typing: true } as unknown as EventTarget, 'n'));
			expect(ctl.events.create).not.toHaveBeenCalled();
			ctl.keydown(key({} as EventTarget, 'n'));
			expect(ctl.events.create).toHaveBeenCalledWith('2026-12-04');
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('swaps the Calendari sheet for the course selection', () => {
		const ctl = controller();
		ctl.calendars.open = true;
		ctl.manageCourses();
		expect(ctl.calendars.open).toBe(false);
		expect(ctl.managing).toBe(true);
	});
});
