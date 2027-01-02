// A view of a device for one scenario. A scenario given up on its time may still be running: everything it does
// through its view fails from then on, and so does what it had already started, at its next step, so that nothing of it
// reaches the browser the next scenario uses. What a call through it throws is known for the machinery's (errors.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import { machineWork, SuiteError } from './errors.ts';

export class Abandoned extends SuiteError {
	readonly code = 'abandoned';
}

/** Ends when the view the running work goes through is given up. */
const running = new AsyncLocalStorage<AbortSignal>();

/** Throws where the work running now belongs to a scenario given up. A device calls it before every command it sends. */
export const checkpoint = (): void => running.getStore()?.throwIfAborted();

/** The same as a signal, for what can be ended while it waits: a program, a request, a pause. */
export const leaseSignal = (): AbortSignal | undefined => running.getStore();

export interface LeaseOptions<T> {
	/** Methods that answer at once and send nothing (notes, names): they answer after the end too. */
	sync?: readonly (keyof T & string)[];
	/** Methods that give another device (a tab, an installed app's window): it is of the same scenario, and ends with it. */
	gives?: readonly (keyof T & string)[];
}

export interface Lease<T> {
	readonly view: T;
	/**
	 * Runs work that answers at once under this lease, and throws where it is given up. A lease made in it ends with this
	 * one: `sync` methods run under none, so a device's own `lease()` is asked through here.
	 */
	within<R>(work: () => R): R;
	/** Gives it up, once; `then` ends what is still running in the pages. */
	abandon(why: string, then?: () => void): void;
}

export function lease<T extends object>(target: T, options: LeaseOptions<T> = {}): Lease<T> {
	const over = new AbortController();
	// A view of a view ends with either.
	const outer = running.getStore();
	const signal = outer ? AbortSignal.any([outer, over.signal]) : over.signal;
	return {
		view: viewOf(target, signal, options),
		within(work) {
			signal.throwIfAborted();
			return running.run(signal, work);
		},
		abandon(why, then) {
			if (over.signal.aborted) return;
			over.abort(new Abandoned(why));
			then?.();
		}
	};
}

function viewOf<T extends object>(target: T, signal: AbortSignal, options: LeaseOptions<T>): T {
	const { sync = [], gives = [] } = options;
	return new Proxy(target, {
		get(object, key) {
			// Read from the object itself: a getter may use its private fields.
			const value: unknown = Reflect.get(object, key, object);
			if (typeof key === 'symbol') return value;
			if (typeof value === 'function') {
				const call = (...args: unknown[]): unknown => Reflect.apply(value, object, args);
				if ((sync as readonly string[]).includes(key)) return call;
				// Async, so that a call on a view given up rejects, as the method would, and never throws.
				return (...args: unknown[]) =>
					running.run(signal, async () => {
						signal.throwIfAborted();
						const answer = await machineWork(() => call(...args));
						return (gives as readonly string[]).includes(key) ? viewOf(answer as T, signal, options) : answer;
					});
			}
			// `bars.measure`, `orientation.set`: a capability is a plain object of methods. Everything else is a value.
			const plain = typeof value === 'object' && value !== null && Object.values(value).some((member) => typeof member === 'function');
			return plain ? viewOf(value, signal, {}) : value;
		}
	});
}
