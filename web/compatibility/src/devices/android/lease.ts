// A copy of a device for one scenario. When the scenario times out it is abandoned: every call made
// through the copy throws from then on, and so does work the copy already started, at its next step
// (each adb command, session command, page call and wait checks the lease it runs under), so code
// still running from that scenario cannot reach the browser the next scenario uses.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Device } from '../device.ts';

export class Abandoned extends Error {
	override name = 'Abandoned';
}

interface Token {
	abandoned: boolean;
}

/** The lease the current call chain runs under, if any. */
const running = new AsyncLocalStorage<Token>();

/** Throws when the work running now belongs to an abandoned lease. Called at every step. */
export function checkLease(what = 'This step') {
	if (running.getStore()?.abandoned) throw new Abandoned(`${what}: this scenario was abandoned after its time ran out`);
}

/** Wraps every method, also of nested members (`bars.measure`, `orientation.set`), with the check. */
export function lease(device: Device): Device & { abandon(): void } {
	const token: Token = { abandoned: false };
	const guard = <T extends object>(target: T, path: string): T =>
		new Proxy(target, {
			get(object, key, receiver) {
				const value = Reflect.get(object, key, receiver);
				if (typeof key === 'symbol' || key === 'info') return value;
				if (typeof value === 'function')
					return (...args: unknown[]) => {
						// A rejected promise, as an async method would give, never a throw from the call itself.
						if (token.abandoned)
							return Promise.reject(new Abandoned(`${path}${String(key)}: this scenario was abandoned after its time ran out`));
						return running.run(token, () => (value as (...a: unknown[]) => unknown).apply(object, args));
					};
				if (value && typeof value === 'object' && !Buffer.isBuffer(value)) return guard(value, `${path}${String(key)}.`);
				return value;
			}
		});
	const copy = guard(device, '') as Device & { abandon(): void };
	return new Proxy(copy, {
		get(object, key, receiver) {
			if (key === 'abandon') return () => void (token.abandoned = true);
			return Reflect.get(object, key, receiver);
		}
	});
}

/** An object whose every method checks the lease before and after it runs (the emulator, a channel). */
export function guarded<T extends object>(target: T): T {
	return new Proxy(target, {
		get(object, key, receiver) {
			const value = Reflect.get(object, key, receiver);
			if (typeof value !== 'function') return value;
			return async (...args: unknown[]) => {
				checkLease(String(key));
				const result = await (value as (...a: unknown[]) => unknown).apply(object, args);
				checkLease(String(key));
				return result;
			};
		}
	});
}
