import { v4 as randomUUID } from 'uuid';
import {
	AffluencesAccountAuth,
	AffluencesDeviceAuth,
	AffluencesError,
	type AffluencesApi
} from '@mybicocca/data-api/affluences';
import { SvelteMap } from 'svelte/reactivity';
import type { Account } from '#lib/data/account.ts';
import { mayTryAgain, type Refusal } from '#lib/api/auth/refusal.ts';
import { RelayError } from '#lib/api/errors.ts';
import type { Health } from '#lib/api/health.ts';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { accountKey } from '#lib/data/keys.ts';
import { singleFlight, withLock } from '#lib/data/locks.ts';
import { cache } from '#lib/data/query.svelte.ts';
import { storageAnswered, visit } from '#lib/data/idb.ts';
import { silent } from '#lib/data/silent.ts';
import { vault } from '#lib/data/vault.ts';
import { steadily } from '#lib/ui/steady.svelte.ts';
import { LIBRARY_ROOT_ID } from './model.ts';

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
	/** What became of the token, once Affluences refused it, and when it last worked. */
	refusal?: Refusal;
	checked?: { works: boolean; at: number };
}

export interface LibraryLink {
	email: string | null;
	/** Present once an email is validated. */
	auth: AffluencesAccountAuth | undefined;
	expired: boolean;
}

/** One answer about the token serves every call that found it refused, for this long. */
const CHECK_MS = 60_000;
const CHANNEL = 'mybicocca-library';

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

/** The link, or that the storage gives no answer about it, and whether it is being asked again. */
type Told = LibraryLink | { asking: boolean };

class LibraryLinks {
	readonly #views = new SvelteMap<string, LibraryLink>();
	readonly #links = new Map<string, Promise<StoredLink>>();
	readonly #devices = new Map<string, Promise<Device>>();

	/** The accounts whose link the storage gave no answer about, and whether it is being asked again. */
	readonly #unanswered = new SvelteMap<string, { asking: boolean }>();
	readonly #asking = new Map<string, Promise<void>>();

	/** What the pages are told of each account's link, which moves them: only between presses. */
	readonly #telling = new Map<string, ReturnType<typeof steadily<Told>>>();
	/** The accounts whose link is known, though a press may still keep it from the pages. */
	readonly #known = new Set<string>();

	/** The account's link; undefined while it is read, which starts on first ask. */
	of(account: Owner): LibraryLink | undefined {
		const view = this.#views.get(account.id);
		if (view === undefined && !this.#unanswered.has(account.id)) void this.ask(account);
		return view;
	}

	/** `atOnce` for what the student did: it is on the page as the call that did it ends. */
	#show(id: string, told: Told, atOnce = false): void {
		if ('expired' in told) this.#known.add(id);
		// A link that is known stands, also before the pages have it.
		else if (this.#known.has(id)) return;
		const show = (now: Told) => {
			if ('expired' in now) {
				this.#views.set(id, now);
				this.#unanswered.delete(id);
			} else this.#unanswered.set(id, now);
		};
		let telling = this.#telling.get(id);
		if (telling === undefined) this.#telling.set(id, (telling = steadily<Told>(show)));
		if (atOnce) {
			telling.drop();
			show(told);
		} else telling.tell(told);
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
		this.#listen();
		let asking = this.#asking.get(id);
		if (asking === undefined) {
			if (this.#unanswered.has(id)) this.#show(id, { asking: true }, true);
			asking = this.#refreshView(account)
				.catch((error: unknown) => {
					if (silent(error)) {
						this.#show(id, { asking: false });
						// A moment later: what gave no answer may be over already (a page left meanwhile).
						void storageAnswered().then(() =>
							setTimeout(() => void this.ask(account), ASK_AGAIN_MS)
						);
						return;
					}
					// A vault that can't be read or written: the pages wait for the link, so they go on without.
					if (!this.#known.has(id)) this.#show(id, NO_LINK);
				})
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
		await linking(account, () => this.#write(account, { email, authToken, expired: false }, true));
		this.#tell(account);
	}

	/** Forgets the email, its token and its bookings; the device stays checked in. */
	async unlink(account: Owner): Promise<void> {
		await cache.remove(myReservationsKey(account));
		await linking(account, () => this.#write(account, UNLINKED, true));
		this.#tell(account);
	}

	/**
	 * What a refusal of the token means, by the rule of refusal.ts: the link has `ended`, the token `works`
	 * after all, or nobody can tell yet, and everything stays as it is. The student's list is what is asked
	 * for, the smallest thing the token opens. An ended link keeps its email, and the bookings last read.
	 */
	checkToken(
		account: Owner,
		api: AffluencesApi,
		auth: AffluencesAccountAuth
	): Promise<'ended' | 'works' | 'unclear'> {
		const key = linkVaultKey(account);
		return singleFlight(`auth:${account.id}:affluences`, async () => {
			const stored = await vault.get<StoredLink>(key);
			if (stored?.authToken !== auth.authToken) {
				// Linked again in another tab meanwhile, or not any more.
				await this.#readAgain(account);
				return 'unclear';
			}
			if (stored.expired) return 'ended';
			const age = stored.checked === undefined ? -1 : Date.now() - stored.checked.at;
			if (stored.checked && age >= 0 && age < CHECK_MS) {
				return stored.checked.works ? 'works' : 'unclear';
			}
			/* False when it was linked again, unlinked or signed out of meanwhile: that stands. */
			const keep = async (next: Partial<StoredLink>) => {
				return linking(account, async () => {
					const now = await vault.get<StoredLink>(key);
					if (now?.authToken !== auth.authToken) return false;
					await this.#write(account, { ...stored, ...next });
					return true;
				});
			};
			const checked = async (works: boolean, refusal?: Refusal) => {
				const kept = await keep({ refusal, checked: { works, at: Date.now() } });
				return works && kept ? ('works' as const) : ('unclear' as const);
			};
			const ask = async () => {
				try {
					await api.account.getMyReservations(auth);
					return 'works';
				} catch (error) {
					return toDataError(error).kind === 'auth' ? 'refused' : 'unclear';
				}
			};
			let refusal = stored.refusal;
			if (refusal === undefined) {
				const said = await ask();
				if (said !== 'refused') return checked(said === 'works');
				refusal = { at: Date.now(), tries: 1 };
			}
			if (!(await mayTryAgain('library', refusal, () => health(api), Date.now))) {
				return checked(false, refusal);
			}
			const said = await ask();
			if (said !== 'refused') {
				return checked(said === 'works', said === 'works' ? undefined : refusal);
			}
			if (!(await keep({ expired: true, refusal: { ...refusal, tries: 2, ended: true } }))) {
				return 'unclear';
			}
			this.#tell(account);
			return 'ended';
		});
	}

	/**
	 * What a call failed with that was made with the link's token: that the link has ended only once that is
	 * settled, otherwise that Affluences gives nothing for now.
	 */
	async refused(
		account: Owner,
		api: AffluencesApi,
		auth: AffluencesAccountAuth,
		error: unknown
	): Promise<unknown> {
		if (toDataError(error).kind !== 'auth') return error;
		const state = await this.checkToken(account, api, auth).catch(() => 'unclear' as const);
		return state === 'ended'
			? error
			: new DataFailure(
					{ kind: 'unavailable', service: 'affluences', status: 401 },
					{ cause: error }
				);
	}

	/** The device's key was refused: it is checked in again, under the same id. */
	async renewDevice(api: AffluencesApi): Promise<AffluencesDeviceAuth> {
		const { deviceId } = await this.#device();
		this.#devices.set(DEVICE_VAULT_KEY, Promise.resolve({ deviceId, apiKey: null }));
		return this.deviceAuth(api);
	}

	/**
	 * Asks Affluences with this browser's key. One that doesn't count any more is renewed, once: the
	 * student never sees it.
	 */
	async asDevice<T>(
		api: AffluencesApi,
		ask: (auth: AffluencesDeviceAuth) => Promise<T>
	): Promise<T> {
		const device = await this.deviceAuth(api);
		return ask(device).catch(async (error: unknown) => {
			if (toDataError(error).kind !== 'auth') throw error;
			return ask(await this.renewDevice(api));
		});
	}

	#link(account: Owner): Promise<StoredLink> {
		return remembered(this.#links, linkVaultKey(account), initialLink);
	}

	#device(): Promise<Device> {
		return remembered(this.#devices, DEVICE_VAULT_KEY, initialDevice);
	}

	/** The app's other tabs read the link again. */
	#tell(account: Owner): void {
		this.#listen();
		this.#channel?.postMessage(account.id);
	}

	#channel: BroadcastChannel | undefined;

	#listen(): void {
		if (this.#channel || typeof BroadcastChannel === 'undefined') return;
		this.#channel = new BroadcastChannel(CHANNEL);
		this.#channel.onmessage = ({ data }) => {
			if (typeof data === 'string' && this.#known.has(data)) {
				void this.#readAgain({ id: data }).catch(() => undefined);
			}
		};
	}

	#readAgain(account: Owner): Promise<void> {
		this.#links.delete(linkVaultKey(account));
		// The device may have been checked in there, too.
		this.#devices.delete(DEVICE_VAULT_KEY);
		return this.#refreshView(account);
	}

	async #refreshView(account: Owner, atOnce = false): Promise<void> {
		const [stored, device] = await Promise.all([this.#link(account), this.#device()]);
		const auth =
			device.apiKey && stored.authToken && !stored.expired
				? new AffluencesAccountAuth(device.apiKey, stored.authToken)
				: undefined;
		this.#show(account.id, { email: stored.email, auth, expired: stored.expired }, atOnce);
	}

	async #write(account: Owner, link: StoredLink, atOnce = false): Promise<void> {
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
		await this.#refreshView(account, atOnce);
	}
}

/** One write of the link at a time, in all tabs: none on what another just replaced. */
const linking = <T>(account: Owner, write: () => Promise<T>) =>
	withLock(`library-link:${account.id}`, write, { waitMs: 2_000, without: true });

/** Affluences' health: a public page of the library, asked now and without an account. */
async function health(api: AffluencesApi): Promise<Health> {
	try {
		await api.sites.getChildren(LIBRARY_ROOT_ID);
		return 'up';
	} catch (error) {
		const down =
			(error instanceof AffluencesError && error.status >= 500) ||
			(error instanceof RelayError &&
				(error.code === 'upstream_timeout' || error.code === 'upstream_unreachable'));
		return down ? 'down' : 'unknown';
	}
}

export const libraryLinks = new LibraryLinks();
