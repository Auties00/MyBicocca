<script lang="ts">
	import '#lib/styles/index.css';
	import { onMount, type Snippet } from 'svelte';
	import { afterNavigate, beforeNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { startWhenShown } from '#lib/data/preloadRecovery.ts';
	import {
		belongsHere,
		leaveDocument,
		onSlowToLeave,
		retryLeaving
	} from '#lib/features/auth/signInDocument.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { registerServiceWorker } from '#lib/data/serviceWorker.ts';
	import { currentScreen, screenContent } from '#lib/telemetry/install.ts';
	import { firstScreen } from '#lib/telemetry/loads.ts';
	import { telemetry } from '#lib/telemetry/index.ts';
	import { screenName } from '#lib/telemetry/screens.ts';
	import { syncThemeColor, theme } from '#lib/ui/theme.svelte.ts';
	import { keepEndInReach } from '#lib/ui/endInReach.ts';
	import { installedOnIos } from '#lib/ui/files.ts';
	import { keepFixedInPlace } from '#lib/ui/fixedInPlace.ts';
	import { keepToStart } from '#lib/ui/pageStart.ts';
	import { followStuckHeight } from '#lib/ui/stuckHeight.ts';
	import { followKeys } from '#lib/ui/unheardKeys.ts';
	import { trackViewportMetrics } from '#lib/ui/viewport.ts';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { closeOnBack } from '#lib/ui/backClosesWindow.ts';
	import ToastHost from '#lib/ui/ToastHost.svelte';
	import TooltipHost from '#lib/ui/TooltipHost.svelte';
	import TurnPhone from '#lib/ui/TurnPhone.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	document.documentElement.lang = getLocale();
	/* The ring of a slow start (app.html): the first screen, or the error page, takes its place. */
	document.getElementById('starting')?.remove();

	/*
	 * Read once the frame is painted and its styles are current: read as the app mounts, the
	 * page's background forces a style recalculation of everything just built.
	 */
	$effect(() => {
		void theme.resolved;
		void theme.palette;
		const frame = requestAnimationFrame(() => setTimeout(syncThemeColor));
		return () => cancelAnimationFrame(frame);
	});

	onMount(() => {
		registerServiceWorker();
		const untrack = trackViewportMetrics();
		const unfollow = followStuckHeight();
		const forget = followKeys();
		const unreach = keepEndInReach();
		const letStand = keepFixedInPlace();
		const letGo = installedOnIos() ? keepToStart() : undefined;
		return () => {
			untrack();
			unfollow();
			forget();
			unreach();
			letStand();
			letGo?.();
		};
	});
	/*
	 * The app has started once a page of its own is shown and stays a moment: not the error page,
	 * which is drawn inside this layout too when a page's own code did not arrive (a stale
	 * index.html after a deploy): counted as a start, its reloads would begin a fresh list each time
	 * (preloadRecovery.ts) and the page would restart for ever.
	 */
	$effect(() => startWhenShown(page.error));

	/*
	 * The E-Learning sign-in and the app never share a document (see `signInDocument.ts`, which stops
	 * the browser's back and forward first): any other way across loads the page instead.
	 */
	const fits = $derived(belongsHere(page.url.pathname));
	$effect(() => {
		if (!fits) leaveDocument();
	});
	/* The other side's page is slow to come: said, with a retry, instead of a page that does nothing. */
	let slow = $state(false);
	let retrying = $state(false);
	$effect(() => onSlowToLeave(() => (slow = true)));
	async function retry() {
		retrying = true;
		await retryLeaving();
		retrying = false;
	}
	/* Back with a window open closes it. A page's guards run before this, and leave such a step to it. */
	beforeNavigate(closeOnBack);
	beforeNavigate(({ to, willUnload, cancel }) => {
		if (willUnload || !to || belongsHere(to.url.pathname)) return;
		cancel();
		window.location.assign(to.url);
	});

	/*
	 * Screens for telemetry, by route id (never the address, which holds ids): a view of each, and
	 * how long its content takes from the navigation starting. A navigation within one screen,
	 * such as a changed query, starts no new one. `onNavigate` runs only for a navigation that goes
	 * ahead, which a leave guard's `beforeNavigate` may still cancel.
	 */
	beforeNavigate(({ to, from, willUnload }) => {
		if (!willUnload && to?.route.id !== from?.route.id) screenContent.navigating();
	});
	onNavigate(({ to, from }) => {
		if (to?.route.id !== from?.route.id) screenContent.rendering();
	});
	afterNavigate(({ from, to }) => {
		if (from !== null && from.route.id === to?.route.id) return;
		const name = screenName(to?.route.id);
		currentScreen.name = name;
		screenContent.shown(name);
		if (from === null) firstScreen(telemetry, name);
	});
</script>

{#if slow}
	<main class="slow">
		<ErrorState size="page" message={m.common_error_timeout()} {retrying} onretry={retry} />
	</main>
{:else if fits}
	{@render children()}
{/if}

<ToastHost />
<TooltipHost />
<TurnPhone />

<style>
	.slow {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: var(--sp-4) calc(var(--sp-4) + var(--safe-right)) var(--sp-4)
			calc(var(--sp-4) + var(--safe-left));
	}
</style>
