import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let looked: () => void;
vi.mock('./viewport.ts', () => ({
	onViewportChange: (listener: () => void) => {
		looked = listener;
		return () => (looked = () => {});
	}
}));

class Field extends EventTarget {
	isConnected = true;
	selectionStart: number | null = 2;
	selectionEnd: number | null = 2;
	selectionDirection = 'none' as const;
	did: string[] = [];
	constructor(
		private doc: { activeElement: unknown; body: object },
		private kind = 'input'
	) {
		super();
	}
	matches(selector: string) {
		return selector.split(', ').includes(this.kind);
	}
	blur() {
		this.did.push('blur');
		this.doc.activeElement = this.doc.body;
	}
	focus() {
		this.did.push('focus');
		this.doc.activeElement = this;
		if (this.selectionStart !== null) this.selectionStart = this.selectionEnd = 4;
	}
	setSelectionRange(start: number, end: number) {
		this.selectionStart = start;
		this.selectionEnd = end;
	}
}

/** A phone in use: `height` of its window's 640 px are in sight, as Safari tells it. */
async function phone({ vendor = 'Apple Computer, Inc.', kind = 'input' } = {}) {
	vi.resetModules();
	const { followKeys, hearKeys } = await import('./unheardKeys.ts');
	const body = { matches: () => false };
	const doc = { activeElement: body as unknown, body };
	const vv = { height: 640, offsetTop: 0 };
	const listening = new Set<string>();
	vi.stubGlobal('document', doc);
	vi.stubGlobal('navigator', { vendor });
	const win = {
		innerHeight: 640,
		visualViewport: vv,
		addEventListener: (type: string) => listening.add(type),
		removeEventListener: (type: string) => listening.delete(type)
	};
	vi.stubGlobal('window', win);
	looked = () => {};
	const unfollow = followKeys();
	const field = new Field(doc, kind);
	const tell = (height: number, { offsetTop = 0, innerHeight = 640 } = {}) => {
		Object.assign(vv, { height, offsetTop });
		win.innerHeight = innerHeight;
		looked();
	};
	/** The field in use with its keys told of, then the phone turned and turned back: Safari says 640. */
	const turnedBack = () => {
		doc.activeElement = field;
		tell(386);
		doc.activeElement = { matches: () => false };
		tell(278);
		tell(640);
		doc.activeElement = field;
		hearKeys(field as unknown as HTMLElement);
	};
	return { doc, field, listening, tell, turnedBack, hearKeys, unfollow };
}

describe('a field whose keyboard Safari did not tell of, once the phone is upright again', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('is left and given the focus again after a moment, the page hearing nothing of it', async () => {
		const { field, listening, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(1249);
		expect(field.did).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(field.did).toEqual(['blur']);
		expect([...listening]).toEqual(['focus', 'blur', 'focusin', 'focusout']);
		vi.advanceTimersByTime(99);
		expect(field.did).toEqual(['blur']);
		vi.advanceTimersByTime(1);
		expect(field.did).toEqual(['blur', 'focus']);
		expect(listening.size).toBe(0);
	});

	it('keeps its caret, and one without a caret is asked for none', async () => {
		const pin = await phone();
		pin.turnedBack();
		vi.advanceTimersByTime(1500);
		expect([pin.field.selectionStart, pin.field.selectionEnd]).toEqual([2, 2]);

		const number = await phone();
		number.field.selectionStart = number.field.selectionEnd = null;
		number.turnedBack();
		vi.advanceTimersByTime(1500);
		expect(number.field.did).toEqual(['blur', 'focus']);
		expect(number.field.selectionStart).toBeNull();
	});

	it('keeps what is selected, also where Safari puts the caret at its start', async () => {
		const { field, turnedBack } = await phone();
		field.selectionStart = 4;
		field.selectionEnd = 7;
		turnedBack();
		vi.advanceTimersByTime(1500);
		expect([field.selectionStart, field.selectionEnd]).toEqual([4, 7]);
	});

	it('is left once a turn, though the height stays as it is, as with the keys gone', async () => {
		const { field, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual(['blur', 'focus']);
		field.dispatchEvent(new Event('input'));
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual(['blur', 'focus']);
	});

	it('is left once where the phone was turned twice within the second', async () => {
		const { field, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(500);
		turnedBack();
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual(['blur', 'focus']);
	});

	it('is not left while something is typed, nor in the middle of a word being put together', async () => {
		const { field, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(900);
		field.dispatchEvent(new Event('input'));
		vi.advanceTimersByTime(900);
		field.dispatchEvent(new Event('compositionstart'));
		vi.advanceTimersByTime(30_000);
		expect(field.did).toEqual([]);
		field.dispatchEvent(new Event('compositionend'));
		vi.advanceTimersByTime(1250);
		expect(field.did).toEqual(['blur']);
	});

	it('is left once Safari says that all is in sight, however late in those seconds', async () => {
		const { field, tell, turnedBack } = await phone();
		turnedBack();
		tell(278);
		vi.advanceTimersByTime(3000);
		expect(field.did).toEqual([]);
		tell(640);
		vi.advanceTimersByTime(1500);
		expect(field.did).toEqual(['blur', 'focus']);
	});

	it('is left alone where that comes for a moment only, or after those seconds', async () => {
		const { field, tell, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(700);
		tell(386);
		vi.advanceTimersByTime(6000);
		tell(640);
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it('is left alone where Safari tells of the keys in time', async () => {
		const { field, tell, turnedBack } = await phone();
		turnedBack();
		tell(386);
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it('is left alone where the window shrank with the page scrolled: the keys are told of', async () => {
		const { field, tell, turnedBack } = await phone();
		turnedBack();
		tell(386, { offsetTop: 189, innerHeight: 386 });
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it('is left alone where the app was put aside within the second and opened again much later', async () => {
		const { field, turnedBack } = await phone();
		turnedBack();
		vi.advanceTimersByTime(500);
		vi.setSystemTime(Date.now() + 600_000);
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it('is left alone where no keyboard was told of before: it is typed in on one of its own', async () => {
		const { doc, field, hearKeys } = await phone();
		doc.activeElement = field;
		hearKeys(field as unknown as HTMLElement);
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it.each([
		['in another browser', { vendor: 'Google Inc.' }],
		['in Firefox', { vendor: '' }],
		['where it is no line or box of text', { kind: 'div' }]
	])('is left alone %s', async (_, of) => {
		const { field, turnedBack } = await phone(of);
		turnedBack();
		vi.advanceTimersByTime(60_000);
		expect(field.did).toEqual([]);
	});

	it('is left alone once the keys were closed or another field is in use, before or in that moment', async () => {
		const gone = await phone();
		gone.turnedBack();
		gone.doc.activeElement = gone.doc.body;
		vi.advanceTimersByTime(60_000);
		expect(gone.field.did).toEqual([]);

		const going = await phone();
		going.turnedBack();
		vi.advanceTimersByTime(1250);
		going.doc.activeElement = {};
		vi.advanceTimersByTime(60_000);
		expect(going.field.did).toEqual(['blur']);
		expect(going.listening.size).toBe(0);
	});
});
