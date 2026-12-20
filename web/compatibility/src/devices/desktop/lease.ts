// A copy of a device for one scenario. Once abandoned, every member throws, and so does work it
// started that is still running: each member runs inside the lease's scope (AsyncLocalStorage), and
// the device checks that scope before every command it sends (`checkpoint`), so an abandoned
// scenario's code stops at its next step instead of reaching the browser the next scenario uses.
// An app window opened through a lease is leased with it.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { CallOptions, Device, Point } from '../device.ts';

interface Scope {
	abandoned: boolean;
	parent?: Scope;
}

const scopes = new AsyncLocalStorage<Scope>();

/** Something a device does when a lease of it is abandoned (end the calls still in its pages). */
export const ABANDON = Symbol('abandon');

export class Abandoned extends Error {
	override name = 'Abandoned';
	constructor() {
		super('This scenario timed out: its device was abandoned');
	}
}

function abandoned(scope: Scope | undefined): boolean {
	for (let s = scope; s; s = s.parent) if (s.abandoned) return true;
	return false;
}

/** Throws when the work running now belongs to an abandoned lease. */
export function checkpoint() {
	if (abandoned(scopes.getStore())) throw new Abandoned();
}

export function lease(device: Device, parent?: Scope): Device & { abandon(): void } {
	const scope: Scope = { abandoned: false, parent };
	const enter = <R>(work: () => Promise<R>): Promise<R> =>
		scopes.run(scope, async () => {
			checkpoint();
			return work();
		});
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
	const optional = <K extends keyof Device>(key: K) =>
		d[key]
			? guard((...a: unknown[]) => (d[key] as (...a: unknown[]) => Promise<unknown>)(...a))
			: undefined;
	const copy: Device & { abandon(): void } = {
		get info() {
			return d.info;
		},
		open: guard((url: string) => d.open(url)),
		back: guard(() => d.back()),
		forward: guard(() => d.forward()),
		reload: guard(() => d.reload()),
		call: ((name: never, args: never, options?: CallOptions) =>
			enter(() => d.call(name, args, options))) as Device['call'],
		locate: guard((what: { css: string; text?: string }) => d.locate(what)),
		press: guard((what: { css: string; text?: string }) => d.press(what)),
		fill: guard((what: { css: string }, text: string) => d.fill(what, text)),
		key: optional('key') as Device['key'],
		swipe: guard((from: Point, to: Point, ms?: number) => d.swipe(from, to, ms)),
		screenshot: guard((of: 'viewport' | 'screen') => d.screenshot(of)),
		apply: optional('apply') as Device['apply'],
		reset: guard(() => d.reset()),
		lease: () => {
			checkpoint();
			if (abandoned(scope)) throw new Abandoned();
			return lease(d, scope);
		},
		alive: guard(() => d.alive()),
		restart: guard(() => d.restart()),
		reopen: guard((url: string) => d.reopen(url)),
		close: guard(() => d.close()),
		window: wrap(d.window),
		orientation: wrap(d.orientation),
		posture: wrap(d.posture),
		keyboard: wrap(d.keyboard),
		bars: wrap(d.bars),
		popups: wrap(d.popups),
		inspect: optional('inspect') as Device['inspect'],
		windowing: wrap(d.windowing),
		cpu: optional('cpu') as Device['cpu'],
		print: optional('print') as Device['print'],
		install: d.install
			? guard(async (url: string) => lease(await d.install!(url), scope))
			: undefined,
		opened: d.opened ? guard(async () => lease(await d.opened!(), scope)) : undefined,
		film: wrap(d.film),
		abandon() {
			if (scope.abandoned) return;
			scope.abandoned = true;
			// The calls the abandoned scenario left running in the page end now.
			(d as { [ABANDON]?: () => void })[ABANDON]?.();
		}
	};
	for (const key of Object.keys(copy) as (keyof Device)[])
		if (copy[key] === undefined) delete copy[key];
	return copy;
}
