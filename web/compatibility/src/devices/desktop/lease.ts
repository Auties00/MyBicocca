// A copy of a device for one scenario. Once abandoned, every member throws, and so does work it
// started that is still running: each member runs inside the lease's scope (AsyncLocalStorage), and
// the device checks that scope before every command it sends (`checkpoint`), so an abandoned
// scenario's code stops at its next step instead of reaching the browser the next scenario uses.
// An app window opened through a lease is leased with it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { machineWork } from '../../core/errors.ts';
import { Abandoned, type CallOptions, type Device, type Point } from '../device.ts';

interface Scope {
	abandoned: boolean;
	parent?: Scope;
}

const scopes = new AsyncLocalStorage<Scope>();

/** Something a device does when a lease of it is abandoned (end the calls still in its pages). */
export const ABANDON = Symbol('abandon');

const ABANDONED = 'This scenario timed out: its device was abandoned';

function abandoned(scope: Scope | undefined): boolean {
	for (let s = scope; s; s = s.parent) if (s.abandoned) return true;
	return false;
}

/** Throws when the work running now belongs to an abandoned lease. */
export function checkpoint() {
	if (abandoned(scopes.getStore())) throw new Abandoned(ABANDONED);
}

export function lease(device: Device, parent?: Scope): Device & { abandon(): void } {
	const scope: Scope = { abandoned: false, parent };
	const enter = <R>(work: () => Promise<R>): Promise<R> =>
		machineWork(() =>
			scopes.run(scope, async () => {
				checkpoint();
				return work();
			})
		);
	const guard =
		<A extends unknown[], R>(f: (...args: A) => Promise<R>) =>
		(...args: A): Promise<R> =>
			enter(() => f(...args));
	const wrap = <T extends object>(member: T | undefined): T | undefined => {
		if (!member) return undefined;
		const copy = {} as Record<string, unknown>;
		for (const key of Object.keys(member) as (keyof T & string)[]) {
			const descriptor = Object.getOwnPropertyDescriptor(member, key)!;
			if (typeof descriptor.value === 'function')
				copy[key] = guard((descriptor.value as (...a: unknown[]) => Promise<unknown>).bind(member));
			else
				Object.defineProperty(copy, key, {
					enumerable: true,
					get: () => (member as Record<string, unknown>)[key]
				});
		}
		return copy as T;
	};
	const d = device;
	const { install, opened } = d;
	const optional = <A extends unknown[], R>(f: ((...args: A) => Promise<R>) | undefined) =>
		f && guard((...args: A) => f.apply(d, args));
	// Every member of Device is listed: one added to Device and missing here fails to compile.
	const copy = {
		get info() {
			return d.info;
		},
		open: guard((url: string) => d.open(url)),
		openUnmarked: optional(d.openUnmarked),
		back: guard(() => d.back()),
		forward: guard(() => d.forward()),
		backKey: optional(d.backKey),
		closeOpened: optional(d.closeOpened),
		fullScreenHint: optional(d.fullScreenHint),
		leaveVideo: optional(d.leaveVideo),
		reload: guard(() => d.reload()),
		call: ((name: never, args: never, options?: CallOptions) =>
			enter(() => d.call(name, args, options))) as Device['call'],
		locate: guard((what: { css: string; text?: string }) => d.locate(what)),
		press: guard((what: { css: string; text?: string }) => d.press(what)),
		fill: guard((what: { css: string }, text: string) => d.fill(what, text)),
		key: optional(d.key),
		swipe: guard((from: Point, to: Point, ms?: number) => d.swipe(from, to, ms)),
		screenshot: guard((of: 'viewport' | 'screen') => d.screenshot(of)),
		pagePlace: optional(d.pagePlace),
		apply: optional(d.apply),
		reset: guard(() => d.reset()),
		lease: () => {
			checkpoint();
			if (abandoned(scope)) throw new Abandoned(ABANDONED);
			return lease(d, scope);
		},
		alive: guard(() => d.alive()),
		restart: guard(() => d.restart()),
		reopen: guard((url: string) => d.reopen(url)),
		replaceTab: optional(d.replaceTab),
		close: guard(() => d.close()),
		window: wrap(d.window),
		orientation: wrap(d.orientation),
		posture: wrap(d.posture),
		keyboard: wrap(d.keyboard),
		bars: wrap(d.bars),
		popups: wrap(d.popups),
		inspect: optional(d.inspect),
		screenTexts: optional(d.screenTexts),
		startNotes: d.startNotes && (() => d.startNotes!()),
		resetNotes: d.resetNotes && (() => d.resetNotes!()),
		notShown: d.notShown && (() => d.notShown!()),
		actionNotes: d.actionNotes && (() => d.actionNotes!()),
		events: d.events && (() => d.events!()),
		systemState: optional(d.systemState),
		windowing: wrap(d.windowing),
		cpu: optional(d.cpu),
		print: optional(d.print),
		devtoolsCommand: optional(d.devtoolsCommand),
		install: install && guard(async (url: string) => lease(await install.call(d, url), scope)),
		surroundings: optional(d.surroundings),
		opened: opened && guard(async (expect?: RegExp) => lease(await opened.call(d, expect), scope)),
		collectCrashes: optional(d.collectCrashes),
		ownErrors: optional(d.ownErrors),
		film: wrap(d.film),
		abandon() {
			if (scope.abandoned) return;
			scope.abandoned = true;
			// The calls the abandoned scenario left running in the page end now.
			(d as { [ABANDON]?: () => void })[ABANDON]?.();
		}
	} satisfies { [K in keyof Required<Device>]: Device[K] | undefined } & { abandon(): void };
	// A capability the device lacks is absent from the copy too, not a key holding undefined.
	for (const key of Object.keys(copy) as (keyof typeof copy)[])
		if (copy[key] === undefined) delete (copy as Partial<typeof copy>)[key];
	return copy;
}
