<script lang="ts">
	import '#lib/styles/index.css';
	import { onMount, type Snippet } from 'svelte';
	import { afterNavigate, beforeNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { markStarted, STARTED_AFTER_MS } from '#lib/data/preloadRecovery.ts';
	import { registerServiceWorker } from '#lib/data/serviceWorker.ts';
	import { currentScreen, screenContent } from '#lib/telemetry/install.ts';
	import { firstScreen } from '#lib/telemetry/loads.ts';
	import { telemetry } from '#lib/telemetry/index.ts';
	import { screenName } from '#lib/telemetry/screens.ts';
	import { syncThemeColor, theme } from '#lib/ui/theme.svelte.ts';
	import { trackViewportMetrics } from '#lib/ui/viewport.ts';
	import ToastHost from '#lib/ui/ToastHost.svelte';
	import TooltipHost from '#lib/ui/TooltipHost.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	document.documentElement.lang = getLocale();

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
		return trackViewportMetrics();
	});
	/*
	 * The app has started once a page of its own is shown and stays a moment: not the error page,
	 * which is drawn inside this layout too when a page's own code did not arrive (a stale
	 * index.html after a deploy): counted as a start, its reloads would begin a fresh list each time
	 * (preloadRecovery.ts) and the page would restart for ever.
	 */
	$effect(() => {
		if (page.error) return;
		const shown = setTimeout(markStarted, STARTED_AFTER_MS);
		return () => clearTimeout(shown);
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

{@render children()}

<ToastHost />
<TooltipHost />
