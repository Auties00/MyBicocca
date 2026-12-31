<script lang="ts" module>
	export type BandStatus = 'online' | 'offline' | 'restored';
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import IconWifiSlash from '~icons/ph/wifi-slash';
	import IconWifiHigh from '~icons/ph/wifi-high';
	import { network } from '#lib/data/network.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** Bindable: whether the band is up ('restored' while "Back online" lingers). */
		status: BandStatus;
		/**
		 * Told the band's block size, for AppShell's `--shell-band`. Measured by a ResizeObserver
		 * alone: binding offsetHeight would force a layout on every mount.
		 */
		onheight?: (height: number) => void;
	}

	let { status = $bindable(), onheight }: Props = $props();

	/** How long "Di nuovo online" stays before the band leaves. */
	const linger = 1600;

	let timer: ReturnType<typeof setTimeout> | undefined;

	function offline() {
		clearTimeout(timer);
		status = 'offline';
	}

	function online() {
		if (status !== 'offline') return;
		status = 'restored';
		timer = setTimeout(() => (status = 'online'), linger);
	}

	$effect(() => {
		if (network.online) untrack(online);
		else offline();
	});

	function measure(size: ResizeObserverSize[] | null | undefined) {
		onheight?.(size?.[0].blockSize ?? 0);
	}
</script>

<!--
	Sits under the top bar on phones and over the content column from 600 px. A page that says it is
	offline in its own words says so to the shell (`holdOfflineNotice`), and the band steps aside.
-->
<div class="anchor" role="status" aria-live="polite">
	<div
		class={['band', status]}
		aria-hidden={status === 'online'}
		bind:borderBoxSize={null, measure}
	>
		{#if status === 'restored'}
			<IconWifiHigh aria-hidden="true" />
			<span>{m.shell_online()}</span>
		{:else}
			<IconWifiSlash class="pulse" aria-hidden="true" />
			<span>
				<strong>{m.shell_offline()}</strong><span class="detail"
					>{` · ${m.shell_offline_detail()}`}</span
				>
			</span>
		{/if}
	</div>
</div>

<style>
	.anchor {
		position: fixed;
		inset: var(--band-top) 0 auto var(--nav-w, 0px);
		z-index: var(--z-band);
		display: flex;
		justify-content: center;
		padding-inline: 12px;
		pointer-events: none;
	}

	/*
	 * In a window too low for the shell's bars (AppShell) it would take a third of what is left: it
	 * stands at the top of the page, under the top bar, in room of its own, and scrolls away with them.
	 */
	@media screen {
		:global(html[data-bars-unpinned] .shell:not(.immersive)) .anchor {
			position: absolute;
		}

		:global(html[data-bars-unpinned] .shell.tabs:not(.immersive)) .anchor {
			inset-block-start: calc(var(--topbar-h) + var(--safe-top) + 6px);
		}

		:global(html[data-bars-unpinned] .shell.offline:not(.immersive, .own-offline-notice) #main) {
			--shell-band: 0px;
			--shell-inset-top: var(--bars-top);
		}

		:global(html[data-bars-unpinned] .shell.band-room:not(.immersive, .own-offline-notice) #main) {
			padding-block-start: calc(var(--band-room) + 14px);
		}
	}

	:global(.shell.own-offline-notice) .anchor {
		display: none;
	}

	.band {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		max-inline-size: 100%;
		padding: 8px 14px 8px 12px;
		/* A pill on one line, a rounded box when a narrow screen wraps it. */
		border-radius: calc(0.5lh + 8px);
		background: var(--band-offline);
		color: var(--on-band);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: balance;
		box-shadow: var(--elev-3);
		transition:
			transform var(--dur-spring) var(--spring-standard),
			opacity var(--dur-base) var(--ease-out),
			background-color var(--dur-base) var(--ease-out);
	}

	.band strong {
		font-weight: 600;
	}

	/* Phones keep the band to one line: the news, without the reassurance. */
	@media (width < 480px) {
		.detail {
			display: none;
		}
	}

	/* An iPhone's page zoomed to 300 % is 125 px wide: beside the icon "offline" needs the margins too. */
	@media (width < 187px) {
		.anchor {
			padding-inline: 4px;
		}

		.band {
			padding-inline: 8px;
		}
	}

	.band :global(svg) {
		inline-size: 18px;
		block-size: 18px;
		flex-shrink: 0;
	}

	.band :global(.pulse) {
		animation: pulse 0.9s var(--ease-in-out) infinite alternate;
	}

	.restored {
		background: var(--band-online);
	}

	.online {
		opacity: 0;
		transform: translateY(calc(-100% - 24px));
	}

	@media (prefers-reduced-motion: reduce) {
		.band :global(.pulse) {
			animation: none;
		}
	}

	@media print {
		.anchor {
			display: none;
		}
	}

	@keyframes pulse {
		to {
			opacity: 0.45;
		}
	}
</style>
