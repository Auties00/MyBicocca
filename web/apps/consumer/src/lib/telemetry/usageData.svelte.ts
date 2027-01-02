import { newDiagnosticId } from './diagnosticId.ts';

const ENABLED_KEY = 'mybicocca:usage-data';
const ID_KEY = 'mybicocca:diagnostic-id';

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Not remembered in private mode; it holds for this visit.
	}
}

/**
 * The user's choice about usage and performance data on the web, and the diagnostic id that
 * groups what this browser sends. On until the user turns it off, as on Android. Turning it off
 * forgets the id, so data sent before and after can't be tied together.
 */
class UsageData {
	#enabled = $state(read(ENABLED_KEY) !== 'off');
	/*
	 * Plain rather than $state: the getter makes the id on first read, which may happen while the
	 * page renders (a derived or template expression), where writing state is forbidden. The id only
	 * changes along with `enabled`, which is reactive, so readers still see the new one.
	 */
	#id = read(ID_KEY) ?? '';

	/** Whether usage data is on, remembered on this device; on until turned off. */
	get enabled(): boolean {
		return this.#enabled;
	}

	set enabled(value: boolean) {
		this.#enabled = value;
		write(ENABLED_KEY, value ? 'on' : 'off');
		if (!value) this.#forgetId();
	}

	/** The diagnostic id, made on first use and kept until usage data is turned off. */
	get id(): string {
		if (this.#id === '') {
			this.#id = newDiagnosticId();
			write(ID_KEY, this.#id);
		}
		return this.#id;
	}

	#forgetId(): void {
		this.#id = '';
		try {
			localStorage.removeItem(ID_KEY);
		} catch {
			// Nothing was stored.
		}
	}
}

export const usageData = new UsageData();
