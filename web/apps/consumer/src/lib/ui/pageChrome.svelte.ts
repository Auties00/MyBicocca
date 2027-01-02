import { createContext, untrack, type Snippet } from 'svelte';
import { page } from '$app/state';
import type { Attachment } from 'svelte/attachments';
import type { Href } from './types.ts';

interface HeaderContent {
	readonly title?: string;
	/** Language of the title when it differs from the UI's. */
	readonly titleLang?: string;
	readonly back?: { readonly href: Href; readonly label: string };
	/** The top bar names the page from the start, not once the title scrolls under it (phones). */
	readonly inBar?: boolean;
}

interface HeaderState extends HeaderContent {
	readonly collapsed: boolean;
	/** The page this state was read from: until the next page's header reports, it is stale. */
	readonly path?: string;
}

/**
 * The top bar's height (`--topbar-h`), for a title watching when it passes under the bar. Only a title
 * of three lines or more, or on a line of its own, makes it taller (`fitTitle`), once it shows. Read when the module loads, before any page renders: read as a header mounts, it would force
 * a style recalculation of the whole page being built.
 */
export const topbarHeight =
	parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 56;

/**
 * What the current page tells the app chrome: its title (shown small in the top bar once the
 * large title scrolls away), where Back goes, and which bars step aside. `PageHeader` writes the
 * title and Back; `<Immersive />` and `<Page tabBar={false}>` hide bars while they are mounted.
 * The shell provides and reads it.
 */
export class PageChrome {
	#header = $state.raw<HeaderState>({ collapsed: false });
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a registry of mounted headings, never rendered
	readonly #headings = new Map<HTMLElement, () => HeaderContent>();
	#scrollRestores = $state(0);

	get header(): Readonly<HeaderState> {
		return this.#header;
	}

	get restoringScroll(): boolean {
		return this.#scrollRestores > 0;
	}

	holdScrollRestore(): () => void {
		untrack(() => this.#scrollRestores++);
		return once(() => untrack(() => this.#scrollRestores--));
	}

	/** Read after scroll restoration so the first frame uses the destination's header state. */
	syncHeading = () => {
		for (const [heading, content] of [...this.#headings].reverse()) {
			if (!heading.isConnected) continue;
			const rect = heading.getBoundingClientRect();
			if (rect.height === 0) continue;
			const current = content();
			this.#setHeader(current, !!current.inBar || rect.bottom <= topbarHeight);
			return;
		}
		this.#setHeader({}, false);
	};

	#setHeader(content: HeaderContent, collapsed: boolean) {
		const header = this.#header;
		// The router's URL, as the top bar compares it: on popstate `location` moves first.
		const path = untrack(() => page.url.pathname);
		if (
			header.path !== path ||
			header.title !== content.title ||
			header.titleLang !== content.titleLang ||
			header.back?.href !== content.back?.href ||
			header.back?.label !== content.back?.label ||
			header.collapsed !== collapsed
		)
			this.#header = { ...content, collapsed, path };
	}

	watchHeading(content: () => HeaderContent): Attachment<HTMLElement> {
		return (heading) => {
			this.#headings.set(heading, content);
			const observer = new IntersectionObserver(this.syncHeading, {
				rootMargin: `-${topbarHeight}px 0px 0px 0px`
			});
			observer.observe(heading);
			/*
			 * Read as the page scrolls too: iPadOS lets a finger pull a page that hardly scrolls far past
			 * its end, and tells the observer nothing of the heading coming back. The bar would stay over
			 * the page's own Back. Captured, for a heading in a pane of its own.
			 */
			const scrolled = () => {
				if (content().inBar || this.restoringScroll) return;
				if (this.#header.path === page.url.pathname) this.syncHeading();
			};
			const listening = { capture: true, passive: true };
			document.addEventListener('scroll', scrolled, listening);
			$effect(() => {
				content();
				untrack(this.syncHeading);
			});
			return () => {
				observer.disconnect();
				document.removeEventListener('scroll', scrolled, listening);
				this.#headings.delete(heading);
				queueMicrotask(this.syncHeading);
			};
		};
	}

	/* Counted, so a page arriving before the one it replaces has let go keeps its hold. */
	#immersive = $state(0);
	#tabBarHidden = $state(0);

	/** Full-screen viewers (video, files): every bar steps aside. */
	get immersive(): boolean {
		return this.#immersive > 0;
	}

	/** Focused flows (editors, multi-step forms): the phone tab bar steps aside, the top bar stays. */
	get tabBarHidden(): boolean {
		return this.#tabBarHidden > 0;
	}

	/** Hides every bar until the returned release is called. Untracked, so an effect can hold it. */
	holdImmersive(): () => void {
		untrack(() => this.#immersive++);
		return once(() => untrack(() => this.#immersive--));
	}

	/** Hides the phone tab bar until the returned release is called. Untracked, as above. */
	holdTabBarHidden(): () => void {
		untrack(() => this.#tabBarHidden++);
		return once(() => untrack(() => this.#tabBarHidden--));
	}

	#fill = $state(0);
	#fillViewport = $state(0);

	/** A page that takes the window's height (Page `fill`), and the one that runs under the bars. */
	get fill(): 'page' | 'viewport' | undefined {
		return this.#fillViewport > 0 ? 'viewport' : this.#fill > 0 ? 'page' : undefined;
	}

	/** Says so until the returned release is called. Untracked, as above. */
	holdFill(fill: 'page' | 'viewport'): () => void {
		if (fill === 'viewport') {
			untrack(() => this.#fillViewport++);
			return once(() => untrack(() => this.#fillViewport--));
		}
		untrack(() => this.#fill++);
		return once(() => untrack(() => this.#fill--));
	}

	#ownOfflineNotice = $state(0);

	/** The page says itself that it is offline: the shell's band steps aside. */
	get ownOfflineNotice(): boolean {
		return this.#ownOfflineNotice > 0;
	}

	/** Says so until the returned release is called. Untracked, as above. */
	holdOfflineNotice(): () => void {
		untrack(() => this.#ownOfflineNotice++);
		return once(() => untrack(() => this.#ownOfflineNotice--));
	}

	/** What holds for every page: over the page, or over its own column beside a navigation pane. */
	notice = $state.raw<Snippet>();

	#paneNavigation = $state(0);

	/**
	 * A section's own navigation pane sits beside its page (ListDetail). The shell's styles read this:
	 * Chrome before 105 and Firefox before 121 have no :has(), and Safari 15.5 does not draw by it again
	 * for what comes later.
	 */
	get paneNavigation(): boolean {
		return this.#paneNavigation > 0;
	}

	/** Says so until the returned release is called. Untracked, as above. */
	holdPaneNavigation(): () => void {
		untrack(() => this.#paneNavigation++);
		return once(() => untrack(() => this.#paneNavigation--));
	}
}

function once(release: () => void): () => void {
	let done = false;
	return () => {
		if (done) return;
		done = true;
		release();
	};
}

export const [getPageChrome, setPageChrome, hasPageChrome] = createContext<PageChrome>();
