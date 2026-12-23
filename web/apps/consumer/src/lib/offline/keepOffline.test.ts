import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepOffline } from './keepOffline.ts';
import { isKeepOffline } from './message.ts';

class FakeWorker extends EventTarget {
	asked: MessagePort[] = [];
	/** Whether it was last asked as the one waiting. */
	asWaiting?: boolean;
	state: ServiceWorkerState = 'installing';
	postMessage(message: unknown, transfer?: unknown) {
		if (!isKeepOffline(message) || message.version !== 'v2') throw new Error('Unknown message');
		this.asWaiting = message.waiting;
		this.asked.push((transfer as MessagePort[])[0]);
	}
	become(state: ServiceWorkerState) {
		this.state = state;
		this.dispatchEvent(new Event('statechange'));
	}
}
class FakeRegistration extends EventTarget {
	installing: FakeWorker | null = null;
	waiting: FakeWorker | null = null;
	active: FakeWorker | null = null;
}

const now = (work: () => void) => work();
const told = () => new Promise((done) => setTimeout(done, 20));

describe('keepOffline', () => {
	let page: EventTarget;
	beforeEach(() => {
		page = new EventTarget();
		vi.stubGlobal('window', page);
		vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
	});
	afterEach(() => vi.unstubAllGlobals());

	it('asks the first worker once it has installed', () => {
		const registration = new FakeRegistration();
		const worker = (registration.installing = new FakeWorker());
		keepOffline(registration, 'v2', now);
		expect(worker.asked).toHaveLength(0);
		registration.installing = null;
		registration.active = worker;
		worker.become('activated');
		expect(worker.asked).toHaveLength(1);
	});

	it('asks at every start, and again when the connection or the student is back', () => {
		const registration = new FakeRegistration();
		const worker = (registration.active = new FakeWorker());
		keepOffline(registration, 'v2', now);
		page.dispatchEvent(new Event('online'));
		document.dispatchEvent(new Event('visibilitychange'));
		expect(worker.asked).toHaveLength(3);
	});

	it('stops asking a worker that has everything, not one that failed', async () => {
		const registration = new FakeRegistration();
		const worker = (registration.active = new FakeWorker());
		keepOffline(registration, 'v2', now);
		worker.asked[0].postMessage(false);
		await told();
		page.dispatchEvent(new Event('online'));
		expect(worker.asked).toHaveLength(2);
		worker.asked[1].postMessage(true);
		await told();
		page.dispatchEvent(new Event('online'));
		expect(worker.asked).toHaveLength(2);
	});

	it('asks the version waiting to take over, not the one that has everything', async () => {
		const registration = new FakeRegistration();
		const old = (registration.active = new FakeWorker());
		keepOffline(registration, 'v2', now);
		old.asked[0].postMessage(true);
		await told();
		const next = (registration.installing = new FakeWorker());
		registration.dispatchEvent(new Event('updatefound'));
		registration.installing = null;
		registration.waiting = next;
		next.become('installed');
		expect([old.asked.length, next.asked.length]).toEqual([1, 1]);
		expect([old.asWaiting, next.asWaiting]).toEqual([false, true]);
	});
});
