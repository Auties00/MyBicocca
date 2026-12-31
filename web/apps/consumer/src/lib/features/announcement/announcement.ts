/** What the team tells everyone, written in the admin site. */
export interface Announcement {
	id: string;
	title: string;
	/** From our own server; still, it is only rendered through `sanitizeHtml`. */
	html: string;
}

/** The team's server, or the one that `npm run dev:admin` runs beside the admin site. */
const LIVE = 'https://lab-api.mybicocca.it/announcement';
const LOCAL = 'http://localhost:8788/announcement';

/** Null in the published demo, whose data is all invented. */
export const ANNOUNCEMENT_URL = import.meta.env.DEV ? LOCAL : __DEMO__ ? null : LIVE;

const TIMEOUT_MS = 10_000;

/** What the server said, or undefined if that isn't an answer. */
export function readAnnouncement(body: unknown): Announcement | null | undefined {
	if (typeof body !== 'object' || body === null || !('announcement' in body)) return undefined;
	const { announcement } = body;
	if (announcement === null) return null;
	if (typeof announcement !== 'object') return undefined;
	const { id, title, html } = announcement as Partial<Record<keyof Announcement, unknown>>;
	const valid = [id, title, html].every((v) => typeof v === 'string' && v !== '');
	return valid ? ({ id, title, html } as Announcement) : undefined;
}

/**
 * What is shown to everyone now. The request says nothing about who asks. Whatever goes wrong gives
 * undefined: nobody needs to know that there might have been an announcement.
 */
export async function askAnnouncement(
	url: string,
	send: typeof fetch = fetch
): Promise<Announcement | null | undefined> {
	try {
		const response = await send(url, {
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		return response.ok ? readAnnouncement(await response.json()) : undefined;
	} catch {
		return undefined;
	}
}

const READ_KEY = 'mybicocca:announcements-read';
/** One is shown at a time, so older ones hardly come back. */
const MAX_READ = 20;

/** The ids of those that were closed in this browser, the newest last. */
export function readIds(): string[] {
	try {
		const ids: unknown = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
		return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
	} catch {
		return [];
	}
}

export function rememberRead(id: string): void {
	try {
		const ids = [...readIds().filter((one) => one !== id), id].slice(-MAX_READ);
		localStorage.setItem(READ_KEY, JSON.stringify(ids));
	} catch {
		// Storage refused (private window): it comes back on the next visit.
	}
}
