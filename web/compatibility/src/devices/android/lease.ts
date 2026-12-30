// A copy of a device for one scenario. When the scenario times out it is abandoned: every call made
// through the copy throws from then on, and so does work the copy already started, at its next step
// (each adb command, session command, page call and wait checks the lease it runs under), so code
// still running from that scenario cannot reach the browser the next scenario uses.
import { AsyncLocalStorage } from 'node:async_hooks';
import { machineWork } from '../../core/errors.ts';
import { Abandoned, type Device } from '../device.ts';

interface Token {
	abandoned: boolean;
}

/** The lease the current call chain runs under, if any. */
const running = new AsyncLocalStorage<Token>();

/** Throws when the work running now belongs to an abandoned lease. Called at every step. */
export function checkLease(what = 'This step') {
	if (running.getStore()?.abandoned) throw new Abandoned(`${what}: this scenario was abandoned after its time ran out`);
}

/**
 * A view of `target` whose every method, nested members' too (`bars.measure`, `orientation.set`),
 * runs under `token` and inside `enter`, and fails once the token is abandoned.
 */
function wrap<T extends object>(target: T, token: Token | undefined, enter: <R>(work: () => R) => R, path = ''): T {
	return new Proxy(target, {
		get(object, key, receiver) {
			const value = Reflect.get(object, key, receiver);
			if (typeof key === 'symbol' || key === 'info') return value;
			if (typeof value === 'function')
				return (...args: unknown[]) => {
					// A rejected promise, as an async method would give, never a throw from the call itself.
					if (token?.abandoned)
						return Promise.reject(new Abandoned(`${path}${String(key)}: this scenario was abandoned after its time ran out`));
					const call = () => enter(() => (value as (...a: unknown[]) => unknown).apply(object, args));
					return machineWork(() => (token ? running.run(token, call) : call()));
				};
			if (value && typeof value === 'object' && !Buffer.isBuffer(value)) return wrap(value, token, enter, `${path}${String(key)}.`);
			return value;
		}
	});
}

/** Wraps every method, also of nested members, with the check. */
export function lease(device: Device): Device & { abandon(): void } {
	const token: Token = { abandoned: false };
	const copy = wrap(device, token, (work) => work()) as Device & { abandon(): void };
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

/**
 * A view of a device whose every call runs under the lease running now (if any) and inside `enter`:
 * a tab a leased device opened belongs to the same scenario, and stops with it.
 */
export function sameLease<T extends object>(target: T, enter: <R>(work: () => R) => R = (work) => work()): T {
	return wrap(target, running.getStore(), enter);
}
