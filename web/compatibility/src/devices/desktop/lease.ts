// A desktop browser for one scenario (core/lease.ts). The device asks `checkpoint` before every command it sends, so
// the code of a scenario given up stops at its next step instead of reaching the browser the next scenario uses. An app
// window, or a tab, opened through a lease is leased with it.
import { lease as leased } from '../../core/lease.ts';
import type { Device } from '../device.ts';

/** Something a device does when a lease of it is abandoned (end the calls still in its pages). */
export const ABANDON = Symbol('abandon');

export function lease(device: Device): Device & { abandon(): void } {
	const { view, within, abandon } = leased<Device>(device, { sync: ['startNotes', 'resetNotes', 'notShown', 'actionNotes', 'events'] });
	const { install, opened } = view;
	const own: Partial<Device> & { abandon(): void } = {
		// At once, also where it throws: a lease of a lease given up.
		lease: () => within(() => lease(device)),
		...(install && { install: async (url) => of(await install(url)) }),
		...(opened && { opened: async (expect) => of(await opened(expect)) }),
		abandon: () =>
			abandon('This scenario timed out: its device was abandoned', () => (device as { [ABANDON]?: () => void })[ABANDON]?.())
	};
	const of = (other: Device) => within(() => lease(other));
	return new Proxy(view as Device & { abandon(): void }, {
		get: (target, key) => (key in own ? Reflect.get(own, key) : Reflect.get(target, key)) as unknown,
		has: (target, key) => key in own || key in target
	});
}
