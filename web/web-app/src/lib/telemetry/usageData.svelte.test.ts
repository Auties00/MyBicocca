import { DIAGNOSTIC_ID } from '@mybicocca/relay/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A `localStorage` kept in memory, as tests run without one. */
class MemoryStorage {
	readonly items = new Map<string, string>();

	getItem(key: string): string | null {
		return this.items.get(key) ?? null;
	}

	setItem(key: string, value: string): void {
		this.items.set(key, value);
	}

	removeItem(key: string): void {
		this.items.delete(key);
	}
}

let storage: MemoryStorage;

/** A fresh store, reading what `storage` holds as a new page load would. */
async function load() {
	vi.resetModules();
	const { usageData } = await import('./usageData.svelte.ts');
	return usageData;
}

beforeEach(() => {
	storage = new MemoryStorage();
	vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('usageData', () => {
	it('is on by default', async () => {
		expect((await load()).enabled).toBe(true);
	});

	it('remembers being turned off, and on again', async () => {
		const usageData = await load();
		usageData.enabled = false;
		expect(storage.getItem('mybicocca:usage-data')).toBe('off');
		expect((await load()).enabled).toBe(false);
		(await load()).enabled = true;
		expect((await load()).enabled).toBe(true);
	});

	it('makes a diagnostic id on first use and keeps it across loads', async () => {
		const first = (await load()).id;
		expect(first).toMatch(DIAGNOSTIC_ID);
		expect(storage.getItem('mybicocca:diagnostic-id')).toBe(first);
		expect((await load()).id).toBe(first);
	});

	it('forgets the id when turned off, so a new one comes when turned back on', async () => {
		const usageData = await load();
		const before = usageData.id;
		usageData.enabled = false;
		expect(storage.getItem('mybicocca:diagnostic-id')).toBeNull();
		usageData.enabled = true;
		const after = usageData.id;
		expect(after).toMatch(DIAGNOSTIC_ID);
		expect(after).not.toBe(before);
	});

	it('works without storage, for this visit', async () => {
		vi.stubGlobal('localStorage', {
			getItem: () => {
				throw new DOMException('denied', 'SecurityError');
			},
			setItem: () => {
				throw new DOMException('denied', 'SecurityError');
			},
			removeItem: () => {
				throw new DOMException('denied', 'SecurityError');
			}
		});
		const usageData = await load();
		expect(usageData.enabled).toBe(true);
		const id = usageData.id;
		expect(id).toMatch(DIAGNOSTIC_ID);
		expect(usageData.id).toBe(id);
		usageData.enabled = false;
		expect(usageData.enabled).toBe(false);
	});
});
