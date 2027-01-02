// What the Android device puts under a scenario's lease (../lease.ts): every command of the emulator asks for it before
// and after it runs, and a tab the page opened is a view of the device that drives that tab.
import { checkpoint } from '../../core/lease.ts';

/** An object whose every method checks the lease before and after it runs (the emulator, a channel). */
export function guarded<T extends object>(target: T): T {
	return new Proxy(target, {
		get(object, key, receiver) {
			const value = Reflect.get(object, key, receiver);
			if (typeof value !== 'function') return value;
			return async (...args: unknown[]) => {
				checkpoint();
				const result = await (value as (...a: unknown[]) => unknown).apply(object, args);
				checkpoint();
				return result;
			};
		}
	});
}

/** A view of `target` whose every call, nested members' too (`bars.measure`), runs inside `enter`. */
export function inside<T extends object>(target: T, enter: <R>(work: () => R) => R): T {
	return new Proxy(target, {
		get(object, key, receiver) {
			const value: unknown = Reflect.get(object, key, receiver);
			if (typeof key === 'symbol' || key === 'info') return value;
			if (typeof value === 'function') return (...args: unknown[]): unknown => enter(() => Reflect.apply(value, object, args) as unknown);
			return value && typeof value === 'object' && !Buffer.isBuffer(value) ? inside(value, enter) : value;
		}
	});
}
