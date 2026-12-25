import { v4 as randomUUID } from 'uuid';
import {
	AffluencesAccountAuth,
	AffluencesDeviceAuth,
	type AffluencesApi
} from '@mybicocca/data-api/affluences';
import { SvelteMap } from 'svelte/reactivity';
import type { Account } from '#lib/data/account.ts';
import { DataFailure } from '#lib/data/errors.ts';
import { accountKey } from '#lib/data/keys.ts';
import { cache } from '#lib/data/query.svelte.ts';
import { storageAnswered, visit } from '#lib/data/idb.ts';
import { silent } from '#lib/data/silent.ts';
import { vault } from '#lib/data/vault.ts';

type Owner = Pick<Account, 'id'>;

/** This browser's Affluences device, checked in once and shared by the accounts signed in here. */
interface Device {
	/** Random, made once: what `checkIn` registers. */
	deviceId: string;
	apiKey: string | null;
}

/**
 * An account's validated email and its bearer token. They live under the account's vault prefix,
 * so signing out forgets them: on a shared library computer the next student never sees, cancels
 * or books with them.
 */
interface StoredLink {
	/** The email the token belongs to; bookings are made with it. */
	email: string | null;
	authToken: string | null;
	/** The token stopped working: the page asks to verify the email again. */
	expired: boolean;
}

export interface LibraryLink {
	email: string | null;
	/** Present once an email is validated. */
	auth: AffluencesAccountAuth | undefined;
	expired: boolean;
}

const DEVICE_VAULT_KEY = 'library/live';
const linkVaultKey = (account: Owner) => `acct/${account.id}/library`;

/** The account's bookings, named after the SDK call so the calendar shares the entry. */
export const myReservationsKey = (account: Owner) =>
	accountKey(account, 'affluences.account.getMyReservations');

const UNLINKED: StoredLink = { email: null, authToken: null, expired: false };
/** How long after the storage answers the link is read again. */
const ASK_AGAIN_MS = 1000;

const NO_LINK: LibraryLink = { email: null, auth: undefined, expired: false };

async function initialLink(): Promise<StoredLink> {
	if (!__DEMO__) return UNLINKED;
	// The demo student has validated their email already, as in the Android demo.
	const { DemoAffluencesLink } = await import('#lib/demo/fixtures/affluences/account.ts');
	return {
		email: DemoAffluencesLink.email,
		authToken: DemoAffluencesLink.authToken,
		expired: false
	};
}

async function initialDevice(): Promise<Device> {
	const deviceId = randomUUID().replace(/-/g, '').slice(0, 16);
	if (!__DEMO__) return { deviceId, apiKey: null };
	const { DemoAffluencesLink } = await import('#lib/demo/fixtures/affluences/account.ts');
	return { deviceId, apiKey: DemoAffluencesLink.apiKey };
}

/** Reads a vault record once, writing its initial value the first time. */
function remembered<T>(
	reads: Map<string, Promise<T>>,
	key: string,
	initial: () => Promise<T>
): Promise<T> {
	let read = reads.get(key);
	if (read === undefined) {
		const since = visit();
		read = vault
			.get<T>(key)
			.then(async (found) => {
				if (found !== undefined) return found;
				const value = await initial();
				// Nothing was stored, so the value holds even where it can't be kept; not on another visit
				// (idb.ts), since when another page may have written one.
				await vault.set(key, value, since).catch((error: unknown) => {
					if (visit() !== since) throw error;
				});
				return value;
			})
			.catch((error: unknown) => {
				reads.delete(key);
				throw error;
			});
		reads.set(key, read);
	}
	return read;
}

class LibraryLinks {
	readonly #views = new SvelteMap<string, LibraryLink>();
	readonly #links = new Map<string, Promise<StoredLink>>();
	readonly #devices = new Map<string, Promise<Device>>();

	/** The accounts whose link the storage gave no answer about, and whether it is being asked again. */
	readonly #unanswered = new SvelteMap<string, { asking: boolean }>();
	readonly #asking = new Map<string, Promise<void>>();

	/** The account's link; undefined while it is read, which starts on first ask. */
	of(account: Owner): LibraryLink | undefined {
		const view = this.#views.get(account.id);
		if (view === undefined && !this.#unanswered.has(account.id)) void this.ask(account);
		return view;
	}

	/**
	 * Set while the storage gives no answer about the account's link: then nothing is known of it, and
	 * a page says so rather than take the student for not linked.
	 */
	unanswered(account: Owner): { asking: boolean } | undefined {
		return this.#views.has(account.id) ? undefined : this.#unanswered.get(account.id);
	}

	/** Reads the link, and again by itself once storage that gave no answer answers. */
	ask(account: Owner): Promise<void> {
		const { id } = account;
		let asking = this.#asking.get(id);
		if (asking === undefined) {
			if (this.#unanswered.has(id)) this.#unanswered.set(id, { asking: true });
			asking = this.#refreshView(account)
				.then(
					() => void this.#unanswered.delete(id),
					(error: unknown) => {
						if (silent(error)) {
							this.#unanswered.set(id, { asking: false });
							// A moment later: what gave no answer may be over already (a page left meanwhile).
							void storageAnswered().then(() =>
								setTimeout(() => void this.ask(account), ASK_AGAIN_MS)
							);
							return;
						}
						// A vault that can't be read or written: the pages wait for the link, so they go on without.
						if (!this.#views.has(id)) this.#views.set(id, NO_LINK);
						this.#unanswered.delete(id);
					}
				)
				.finally(() => this.#asking.delete(id));
			this.#asking.set(id, asking);
		}
		return asking;
	}

	/** The device's credentials, checking the device in with Affluences the first time. */
	async deviceAuth(api: AffluencesApi): Promise<AffluencesDeviceAuth> {
		const device = await this.#device();
		if (device.apiKey) return new AffluencesDeviceAuth(device.apiKey);
		const checkIn = await api.account.checkIn({
			deviceId: device.deviceId,
			deviceLang: 'it',
			lastCheckin: null,
			lastCheckinAdvertPopup: null,
			firebaseToken: null
		});
		if (!checkIn.apiKey) {
			throw new DataFailure({ kind: 'decode', detail: 'Affluences check-in gave no API key' });
		}
		const next = { ...device, apiKey: checkIn.apiKey };
		await vault.set(DEVICE_VAULT_KEY, next);
		this.#devices.set(DEVICE_VAULT_KEY, Promise.resolve(next));
		return new AffluencesDeviceAuth(checkIn.apiKey);
	}

	/** Keeps the token the email validation gave; another email's cached bookings are dropped. */
	async link(account: Owner, email: string, authToken: string): Promise<void> {
		const stored = await this.#link(account);
		if (stored.email !== email) await cache.remove(myReservationsKey(account));
		await this.#write(account, { email, authToken, expired: false });
	}

	/** Forgets the email, its token and its bookings; the device stays checked in. */
	async unlink(account: Owner): Promise<void> {
		await cache.remove(myReservationsKey(account));
		await this.#write(account, UNLINKED);
	}

	/** The server refused the token: it is dropped, the email kept to verify it again. */
	async expire(account: Owner): Promise<void> {
		const stored = await this.#link(account);
		if (stored.authToken === null) return;
		await this.#write(account, { ...stored, authToken: null, expired: true });
	}

	#link(account: Owner): Promise<StoredLink> {
		return remembered(this.#links, linkVaultKey(account), initialLink);
	}

	#device(): Promise<Device> {
		return remembered(this.#devices, DEVICE_VAULT_KEY, initialDevice);
	}

	async #refreshView(account: Owner): Promise<void> {
		const [stored, device] = await Promise.all([this.#link(account), this.#device()]);
		this.#views.set(account.id, {
			email: stored.email,
			auth:
				device.apiKey && stored.authToken
					? new AffluencesAccountAuth(device.apiKey, stored.authToken)
					: undefined,
			expired: stored.expired
		});
	}

	async #write(account: Owner, link: StoredLink): Promise<void> {
		// Not known to be written: read again when next asked for.
		this.#links.delete(linkVaultKey(account));
		try {
			await vault.set(linkVaultKey(account), link);
		} catch (error) {
			if (silent(error))
				void storageAnswered().then(() => this.#refreshView(account).catch(() => undefined));
			throw error;
		}
		this.#links.set(linkVaultKey(account), Promise.resolve(link));
		await this.#refreshView(account);
	}
}

export const libraryLinks = new LibraryLinks();
