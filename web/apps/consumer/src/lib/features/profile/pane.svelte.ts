import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { careerInView } from '#lib/data/careerInView.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import { shell } from '#lib/shell/shell.svelte.ts';
import { UprightQuery, compact, expanded, panesSplit } from '#lib/ui/media.ts';

/*
 * Beside the navigation rail the Profile is a pane over the page the student is on: opening it,
 * and each page inside it (the libretto, a course, the simulator), is a shallow navigation to its
 * `/profile` address, so Back steps out of it and the address can be shared. Loaded directly
 * there, an address of the Profile opens it over the calendar. Where it is a destination of its
 * own (the phones, and the sidebar that lists Profilo) it is a page, at the same addresses.
 */

/** The query parameter that carries a Profile address through the redirect to the calendar. */
export const PROFILE_PARAM = 'profilo';

const ROOT = resolve('profile');

interface ProfileState {
	/** How many entries the pane pushed, so closing it can step back over all of them. */
	depth: number;
}

/**
 * Whether the Profile is a page rather than a pane: on phones, and beside the full sidebar, which
 * lists it among the destinations.
 */
export function profileIsPage(): boolean {
	return compact.current || (expanded.current && !shell.sidebarCollapsed);
}

/** Whether `url` is an address of the Profile. */
export function isProfileUrl(url: Pick<URL, 'pathname'>): boolean {
	return url.pathname === ROOT || url.pathname.startsWith(`${ROOT}/`);
}

/*
 * As `min-width`: Chrome before 104 matches no range (`width >= …`), and the build rewrites the style
 * sheets' ranges, not this one.
 */
const roomBeside = new UprightQuery('(min-width: 1280px)', false);

/**
 * Whether the course at `url` opens beside the libretto rather than on a page of its own: where the
 * Profile's page is wide enough to hold both (from 1280 px, beside the sidebar) and the panes split at
 * all. Never one opened from elsewhere: a course of the study plan stays in the study plan.
 */
export function opensBesideLibretto(url: Pick<URL, 'pathname'>): boolean {
	return isProfileUrl(url) && panesSplit && roomBeside.current && profileIsPage();
}

function profileState(): ProfileState | undefined {
	return (page.state as { profile?: ProfileState }).profile;
}

class ProfilePane {
	/** Whether the pane is open. */
	get open(): boolean {
		return profileState() !== undefined;
	}

	/** The address of the page the pane shows. */
	get url(): URL {
		const shown = page.shallow?.url;
		return shown && isProfileUrl(shown) ? new URL(shown.href) : new URL(ROOT, page.url.href);
	}

	/** Whether the pane shows a page inside it, which Back leaves for the one before. */
	get inner(): boolean {
		return (profileState()?.depth ?? 0) > 1;
	}

	/**
	 * Shows `target`, an address of the Profile: opens the pane on it, or moves inside the open
	 * pane, in place when it is the same page with other options (a tab, a filter).
	 */
	show(target: URL | string = ROOT): void {
		const url = new URL(target, page.url.href);
		careerInView.follow(url);
		if (profileIsPage()) {
			/* The Profile's page opens; the same page with other options replaces itself, and keeps the focus and its place. */
			const same = page.url.pathname === url.pathname;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- an address of the Profile, resolved by the caller
			void goto(`${url.pathname}${url.search}`, { replace: same, reset: !same });
			return;
		}
		const state = profileState();
		const same = state !== undefined && new URL(this.url).pathname === url.pathname;
		const depth = state === undefined ? 1 : same ? state.depth : state.depth + 1;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- an address of the Profile, resolved by the caller
		void goto(`${url.pathname}${url.search}`, {
			shallow: true,
			replace: same,
			state: { ...page.state, profile: { depth } } as App.PageState
		});
	}

	/** Back to the page before inside the pane. */
	back(): void {
		if (this.inner) history.back();
	}

	/**
	 * Steps back out of the pane. The page under it shows the career the pane ended on, even where
	 * its address, which the pane left alone, names the one it was opened on.
	 */
	close(): void {
		const depth = profileState()?.depth ?? 0;
		if (depth === 0) return;
		const account = session.active;
		const career = account && careerInView.of(account);
		this.#kept = account && career && { accountId: account.id, careerId: career.id };
		history.go(-depth);
	}

	#kept: { accountId: string; careerId: number } | undefined;

	/** The career to keep in view after the pane closed, once; undefined otherwise. */
	takeKept(): { accountId: string; careerId: number } | undefined {
		const kept = this.#kept;
		this.#kept = undefined;
		return kept;
	}
}

export const profilePane = new ProfilePane();
