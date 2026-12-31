<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import IconCircleHalf from '~icons/ph/circle-half';
	import IconPalette from '~icons/ph/palette';
	import IconSidebar from '~icons/ph/sidebar-simple';
	import IconKeyboard from '~icons/ph/keyboard';
	import IconUserPlus from '~icons/ph/user-plus';
	import { network } from '#lib/data/network.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DestinationId } from '#lib/ui/destinations.ts';
	import { PageChrome, setPageChrome, topbarHeight } from '#lib/ui/pageChrome.svelte.ts';
	import { internalHref } from '#lib/ui/types.ts';
	import type { AccountModel } from './account.ts';
	import { catalogProvider, keywordList, type CatalogItem } from './catalog.ts';
	import CommandPalette from './CommandPalette.svelte';
	import NavProgress from './NavProgress.svelte';
	import NavSidebar from './NavSidebar.svelte';
	import { shellHref } from './nav.ts';
	import { followBandRoom, type BandRoomChange } from './bandRoom.ts';
	import OfflineBand, { type BandStatus } from './OfflineBand.svelte';
	import { onPageLeft } from './pageLeft.ts';
	import { setupPageTransitions } from './pageTransitions.ts';
	import { registerPaletteProvider } from './palette.svelte.ts';
	import { shell } from './shell.svelte.ts';
	import ShortcutsDialog from './ShortcutsDialog.svelte';
	import { installShortcuts } from './shortcuts.ts';
	import TabBar from './TabBar.svelte';
	import { setupTabMemory } from './tabMemory.svelte.ts';
	import { palettes, theme, themeModes, type Palette } from '#lib/ui/theme.svelte.ts';
	import TopBar from './TopBar.svelte';
	import { barsAside, KeyboardReference, keyboardUp } from './barsAside.ts';
	import { followBarRoom } from './barRoom.ts';
	import { compact, expanded } from '#lib/ui/media.ts';
	import { isTypingTarget } from '#lib/ui/platform.ts';
	import { raisesKeyboard } from '#lib/ui/stuckHeight.ts';
	import { pinchScale, visiblePart } from '#lib/ui/viewport.ts';

	interface Props {
		children: Snippet;
		account: AccountModel;
		/** What holds for every page, over its content; a page that takes the whole window goes without. */
		notice?: Snippet;
	}

	let { children, account, notice }: Props = $props();

	const chrome = setPageChrome(new PageChrome());
	const noticed = $derived(notice !== undefined && !chrome.immersive && chrome.fill !== 'viewport');
	let noticeHeight = $state(0);
	/* Beside a section's navigation pane it stands in the page's column (ListDetail). */
	$effect.pre(() => {
		chrome.notice = noticed ? noticeBox : undefined;
	});
	const measureNotice = (size: ResizeObserverSize[] | null | undefined) =>
		(noticeHeight = size?.[0].blockSize ?? 0);
	const mode = $derived(
		compact.current ? 'tabs' : expanded.current && !shell.sidebarCollapsed ? 'sidebar' : 'rail'
	);
	/*
	 * The keyboard leaves a strip of page, and the tab bar, riding above it, would cover the form being
	 * filled in. While a field has the focus and the page, or the part of it on screen, is so much lower
	 * than it was at this width, the bar stands aside (`keyboardUp`).
	 */
	let typing = $state(false);
	/*
	 * The top bar stands aside too where it would cover the very field being filled in: `barsAside`.
	 * The root's scroll padding then keeps no room for it (`data-bars-aside`, base.css).
	 */
	let short = $state(false);
	$effect(() => {
		const reference = new KeyboardReference(window.innerWidth, window.innerHeight);
		// A Tab pressed: the bar comes back before the focus moves, so it can take the focus.
		let tabbing = false;
		const editing = () =>
			document.activeElement instanceof HTMLElement &&
			document.activeElement.matches('input, textarea, select, [contenteditable]') &&
			!raisesKeyboard(document.activeElement);
		// What brings up a keyboard: not a checkbox, nor a list to choose from, which keep the focus too.
		const typed = () =>
			isTypingTarget(document.activeElement) &&
			document.activeElement?.localName !== 'select' &&
			!raisesKeyboard(document.activeElement);
		const check = () => {
			typing = keyboardUp({
				editing: typed(),
				height: window.innerHeight,
				visualHeight: visiblePart().height,
				pinch: pinchScale(),
				tallest: reference.at(window.innerWidth, window.innerHeight)
			});
			short = barsAside({
				editing: editing(),
				inBar: !!document.activeElement?.closest('[data-shell-topbar]'),
				tabbing,
				height: window.innerHeight,
				visualHeight: window.visualViewport?.height,
				topbar: topbarHeight
			});
		};
		// Leaving one field for the next, the focus is nowhere for a moment.
		const left = () => setTimeout(check);
		const arrived = () => {
			tabbing = false;
			check();
		};
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Tab') return;
			tabbing = true;
			check();
		};
		const resized = () => {
			reference.resized(window.innerWidth, window.innerHeight, typed());
			check();
		};
		window.addEventListener('resize', resized);
		window.visualViewport?.addEventListener('resize', resized);
		document.addEventListener('focusin', arrived);
		document.addEventListener('focusout', left);
		document.addEventListener('keydown', key, true);
		return () => {
			window.removeEventListener('resize', resized);
			window.visualViewport?.removeEventListener('resize', resized);
			document.removeEventListener('focusin', arrived);
			document.removeEventListener('focusout', left);
			document.removeEventListener('keydown', key, true);
		};
	});
	/*
	 * In a window so low that the bars would leave a few lines of page between them (a phone on its
	 * side zoomed to 300%), they no longer stay over it: the top bar scrolls away with the page and
	 * the tab bar stands at its end, in the room it always has there. `followBarRoom`.
	 */
	let unpinned = $state(false);
	let barRoomWatch: ReturnType<typeof followBarRoom> | undefined;
	$effect(() => {
		barRoomWatch = followBarRoom((now) => (unpinned = now));
		return () => barRoomWatch?.stop();
	});
	$effect(() => {
		void [tabBar, chrome.immersive];
		barRoomWatch?.check();
	});
	$effect(() => {
		document.documentElement.toggleAttribute('data-bars-unpinned', unpinned);
		return () => document.documentElement.removeAttribute('data-bars-unpinned');
	});
	$effect(() => {
		document.documentElement.toggleAttribute('data-bars-aside', short);
		return () => document.documentElement.removeAttribute('data-bars-aside');
	});
	const tabBar = $derived(
		compact.current && !chrome.immersive && !chrome.tabBarHidden && (!typing || unpinned)
	);
	$effect(() => {
		document.documentElement.toggleAttribute('data-tab-bar', tabBar);
		return () => document.documentElement.removeAttribute('data-tab-bar');
	});

	let band = $state<BandStatus>(network.online ? 'online' : 'offline');
	let bandHeight = $state(0);
	/* What the page makes of it, which waits for a press and for the page's top (`bandRoom`). */
	let main = $state<HTMLElement>();
	let bandRoom = $state.raw<BandRoomChange>({ over: band !== 'online', room: 0, glides: false });
	const followed = followBandRoom(
		() => main,
		bandRoom.over,
		(change) => (bandRoom = change)
	);
	$effect(() => () => followed.stop());
	$effect(() => {
		/* "Back online" keeps the room there was, whatever its own height. */
		if (band !== 'restored') followed.band(band === 'offline', bandHeight);
	});
	afterNavigate(() => followed.opened());

	const tabs = setupTabMemory(chrome);
	const destinationHref = (id: DestinationId) => tabs.href(id);
	onPageLeft(() => shell.closeLayers());
	setupPageTransitions((navigation) => tabs.scrollFor(navigation), chrome.syncHeading);
	afterNavigate(({ type }) => {
		if (type === 'popstate' && window.scrollY > 0) {
			const release = chrome.holdScrollRestore();
			// Let the restored header paint before re-enabling wordmark transitions.
			requestAnimationFrame(() => requestAnimationFrame(release));
		}
		queueMicrotask(chrome.syncHeading);
	});

	let tabOwner: string | undefined;
	$effect(() => {
		const owner = account.activeId;
		if (tabOwner !== undefined && tabOwner !== owner) tabs.clear();
		tabOwner = owner;
	});

	$effect(() =>
		installShortcuts({
			openPalette: () => (shell.paletteOpen = true),
			toggleSidebar: () => expanded.current && shell.toggleSidebar(),
			openShortcuts: () => (shell.shortcutsOpen = true),
			go: (path) => goto(shellHref(path))
		})
	);

	const themeLabels = {
		system: m.shell_theme_system,
		light: m.shell_theme_light,
		dark: m.shell_theme_dark
	};

	const themeKeywords = {
		system: m.shell_kw_theme_system,
		light: m.shell_kw_theme_light,
		dark: m.shell_kw_theme_dark
	};

	const paletteLabels: Record<Palette, () => string> = {
		bicocca: m.shell_palette_bicocca,
		oceano: m.shell_palette_oceano,
		bosco: m.shell_palette_bosco
	};

	function actions(): CatalogItem[] {
		const group = m.shell_palette_actions();
		const paletteKeywords = keywordList(m.shell_kw_palette);
		const items: CatalogItem[] = [
			...themeModes
				.filter((option) => option !== theme.mode)
				.map((option) => ({
					id: `action:theme-${option}`,
					title: `${m.shell_theme_label()}: ${themeLabels[option]()}`,
					subtitle: m.shell_action_theme(),
					icon: IconCircleHalf,
					group,
					run: () => theme.set({ mode: option }),
					keywords: keywordList(themeKeywords[option])
				})),
			...palettes
				.filter((option) => option !== theme.palette)
				.map((option) => ({
					id: `action:palette-${option}`,
					title: `${m.shell_palette_colors()}: ${paletteLabels[option]()}`,
					subtitle: m.shell_action_theme(),
					icon: IconPalette,
					group,
					run: () => theme.set({ palette: option }),
					keywords: paletteKeywords
				}))
		];
		items.push({
			id: 'action:shortcuts',
			title: m.shell_action_shortcuts(),
			icon: IconKeyboard,
			group,
			shortcut: ['?'],
			run: () => (shell.shortcutsOpen = true)
		});
		if (expanded.current) {
			items.push({
				id: 'action:sidebar',
				title: m.shell_action_sidebar(),
				icon: IconSidebar,
				group,
				shortcut: ['mod', 'b'],
				run: () => shell.toggleSidebar()
			});
		}
		const add = internalHref(account.addAccountHref);
		if (add) {
			items.push({
				id: 'action:add-account',
				title: m.shell_action_add_account(),
				icon: IconUserPlus,
				group,
				href: add
			});
		}
		return items;
	}

	$effect(() => registerPaletteProvider(catalogProvider(actions)));
</script>

{#snippet noticeBox()}
	<div class="notice" bind:borderBoxSize={null, measureNotice}>{@render notice?.()}</div>
{/snippet}

<NavProgress />
<a class="skip" href="#main">{m.shell_skip_to_content()}</a>

<div
	class={[
		'shell',
		mode,
		{
			immersive: chrome.immersive,
			tabbar: tabBar,
			unpinned,
			offline: bandRoom.over,
			'band-room': bandRoom.room > 0,
			glides: bandRoom.glides,
			fill: chrome.fill !== undefined,
			'fill-viewport': chrome.fill === 'viewport',
			'own-offline-notice': chrome.ownOfflineNotice,
			'pane-navigation': chrome.paneNavigation
		}
	]}
	style:--band-h="{bandHeight}px"
	style:--band-room="{bandRoom.room}px"
	style:--notice-h="{noticed ? noticeHeight : 0}px"
>
	{#if !compact.current && !chrome.immersive}
		<NavSidebar
			mode={mode === 'sidebar' ? 'sidebar' : 'rail'}
			collapsible={expanded.current}
			{account}
			{destinationHref}
		/>
	{/if}
	<div class="column">
		{#if !chrome.immersive}
			<TopBar
				{chrome}
				compact={compact.current}
				aside={short && !unpinned}
				{unpinned}
				{account}
				{destinationHref}
			/>
		{/if}
		<main id="main" class="main" tabindex="-1" bind:this={main}>
			{#if noticed && !chrome.paneNavigation}{@render noticeBox()}{/if}
			{@render children()}
		</main>
	</div>
	{#if tabBar}
		<TabBar {destinationHref} {unpinned} />
	{/if}
	<OfflineBand bind:status={band} onheight={(height) => (bandHeight = height)} />
</div>

<CommandPalette />
<ShortcutsDialog />

<style>
	.skip {
		position: fixed;
		inset: 8px auto auto 8px;
		z-index: calc(var(--z-band) + 1);
		padding: 10px 16px;
		border-radius: var(--r-sm);
		background: var(--accent);
		color: var(--on-accent);
		font: var(--type-ui-strong);
		text-decoration: none;
		transform: translateY(calc(-100% - 16px));
	}

	.skip:focus-visible {
		transform: none;
	}

	/*
	 * What the shell's floating bars cover at the viewport's edges, for pages that float UI over
	 * them or run under them: the top bar (always there on phones, appearing over the content once
	 * the title scrolls away from 600 px), the phone tab bar with its gap to the screen's edge, and,
	 * while the offline band shows, the distance from the top to just below it, which the page and
	 * what sticks in it keep clear of too.
	 */
	.shell {
		--shell-content-top: var(--sp-2);
		/* What stands above a page that takes the window's height. */
		--fill-top: calc(var(--shell-content-top) + var(--notice-h, 0px));
		--bars-top: calc(var(--topbar-h) + var(--safe-top));
		--shell-inset-top: max(var(--bars-top), var(--shell-band));
		--shell-inset-bottom: calc(var(--safe-bottom) + var(--chrome-bottom));
		--shell-band: 0px;
		--band-top: calc(var(--safe-top) + 10px);
		--nav-w: 0px;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		min-block-size: 100dvh;
	}

	.tabbar {
		--shell-inset-bottom: calc(
			var(--tabbar-h) + var(--chrome-bottom) + max(10px, var(--safe-bottom))
		);
	}

	/* Unpinned, they cover nothing. */
	.unpinned {
		--bars-top: var(--safe-top);
		--shell-inset-bottom: calc(var(--safe-bottom) + var(--chrome-bottom));
	}

	.tabs:not(.immersive) {
		--shell-content-top: 0px;
		--band-top: calc(var(--bars-top) + 6px);
		--fill-top: calc(
			var(--topbar-h) + var(--safe-top) + var(--shell-content-top) + var(--notice-h, 0px)
		);
	}

	.rail {
		--nav-w: var(--rail-w);
		--navigation-pane-padding: var(--sp-2);
	}

	.sidebar {
		--nav-w: var(--sidebar-w);
	}

	/*
	 * Beside a section's own navigation pane (Services, a course's list) the pane already says
	 * where the page is and leads back: the top bar never slides in, and nothing keeps room for it.
	 * The page chrome says so: not every browser supported can find it out with :has().
	 */
	.immersive,
	.fill-viewport:not(.tabs),
	.pane-navigation:not(.tabs) {
		--bars-top: var(--safe-top);
	}

	.pane-navigation:not(.tabs) :global(.topbar) {
		display: none;
	}

	.immersive {
		--nav-w: 0px;
	}

	/* A page's own offline notice (`holdOfflineNotice`) replaces the band (see OfflineBand). */
	.offline:not(.own-offline-notice) {
		--shell-band: calc(var(--band-top) + var(--band-h) + 6px);
	}

	/* The page starts below it. The map runs under it, and moves its panels itself. */
	.band-room:not(.own-offline-notice):not(.immersive):not(.fill-viewport) {
		--shell-content-top: max(
			var(--sp-2),
			calc(var(--band-top) + var(--band-room) + 6px - var(--page-padding-top))
		);
	}

	.band-room.tabs:not(.own-offline-notice):not(.immersive):not(.fill-viewport) {
		--shell-content-top: calc(var(--band-top) + var(--band-room) + 6px - var(--bars-top));
	}

	.tabs,
	.immersive {
		grid-template-columns: minmax(0, 1fr);
	}

	.column {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		/* The camera's housing, when the phone lies the other way. */
		padding-inline-end: var(--safe-right);
	}

	/* The side navigation keeps clear of the housing on its side; without it the page has to. */
	.tabs .column,
	.immersive .column {
		padding-inline-start: var(--safe-left);
	}

	.main {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		outline: none;
		padding-block-start: var(--shell-content-top);
	}

	.glides .main {
		transition: padding-block-start var(--dur-base) var(--ease-out);
	}

	.notice {
		inline-size: 100%;
		max-inline-size: calc(var(--w-dashboard) + 2 * var(--gutter));
		margin-inline: auto;
		padding: 8px var(--gutter);
	}

	.tabs .main {
		padding-block: var(--shell-content-top) var(--shell-inset-bottom);
	}

	.tabbar .main {
		padding-block-end: calc(var(--shell-inset-bottom) + 18px);
	}

	/* The tab bar itself stands under the page, where its room was. */
	.unpinned.tabbar {
		grid-template-rows: 1fr auto;
	}

	.unpinned.tabbar .main {
		padding-block-end: 18px;
	}

	/*
	 * Below the window as a page opens, its shadow too: empty for a moment, a page would show the bar
	 * and then push it away. The map leaves a strip of it in sight, to scroll the page from.
	 */
	@media screen {
		.unpinned.tabbar:not(.fill-viewport) .column {
			min-block-size: calc(100dvh + var(--sp-7));
		}
	}

	.immersive .main {
		padding: 0;
	}

	/*
	 * <Page fill>: nothing pads for the tab bar; 'viewport' also drops the top padding and, on phones,
	 * runs under the top bar. The page has the window's height of itself, never the column: one that
	 * needs more in a low window (the calendar on a phone on its side) makes the shell as long as the
	 * document, and what sticks in it (the side rail, the top bar) stays in sight to its end. Told by
	 * the page (`holdFill`): not every browser supported has :has().
	 */
	@media screen {
		.shell.fill .main {
			padding-block-end: 0;
		}

		.fill-viewport .main {
			padding-block-start: 0;
		}

		.fill-viewport .main :global([data-page-fill='viewport']) {
			block-size: 100dvh;
		}

		/*
		 * Between unpinned bars the map takes all the window but a strip: moved with a finger itself, it
		 * would leave nowhere to scroll from. A finger's height: `--control-h` grows with the text.
		 */
		.fill-viewport.unpinned .main :global([data-page-fill='viewport']) {
			block-size: calc(100dvh - min(var(--control-h), 44px));
		}
	}

	/* Only the sign-in handoff needs a snapshot of the app content. */
	:global(:root:active-view-transition-type(auth-enter)) .main {
		view-transition-name: page;
	}

	:global(html[data-tab-bar]:not([data-bars-unpinned])) {
		--toast-offset: calc(var(--tabbar-h) + 22px);
	}

	@media print {
		.skip,
		.notice {
			display: none;
		}

		.shell {
			display: block;
			min-block-size: 0;
		}

		.main {
			padding: 0;
		}
	}
</style>
