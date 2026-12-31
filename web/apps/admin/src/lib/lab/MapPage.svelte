<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { still } from '#lib/ui/still.ts';
	import { fade } from 'svelte/transition';
	import Flight from './beacon/Flight.svelte';
	import { Flights } from './beacon/flight.svelte.ts';
	import Browser from './Browser.svelte';
	import Clashes from './Clashes.svelte';
	import { crowdedItems, demoLab } from './demo.ts';
	import { keyOf } from './edits.ts';
	import Inspector from './Inspector.svelte';
	import { printOf } from './items.ts';
	import type { Lab } from './lab.ts';
	import Self from './MapPage.svelte';
	import MapView from './MapView.svelte';
	import Selected from './Selected.svelte';
	import Toolbar from './Toolbar.svelte';

	interface Props {
		lab: Lab;
		/** Where the address points: `#floor-2` to a floor, `#check` to the beacons to check. */
		at?: string;
	}

	let { lab, at = '' }: Props = $props();

	const { editor, venue, readonly } = $derived(lab);
	const flights = new Flights();
	const floor = $derived(
		[...venue.items.floor.keys()].find((f) => at === `#floor-${encodeURIComponent(f)}`)
	);

	const only = $derived(
		editor.selection.size === 1 ? venue.find([...editor.selection][0]) : undefined
	);
	const open = $derived(only ? keyOf(only) : null);
	const listed = $derived(editor.selection.size === 0 || (editor.selection.size === 1 && !only));

	let aside = $state<HTMLElement>();
	let covering = $state(0);

	// Before the page changes, while what a beacon leaves from can still be measured.
	$effect.pre(() => {
		void open;
		untrack(() =>
			flights.go(
				only?.kind === 'beacon'
					? { id: only.id, print: printOf(only), off: only.fields.status !== 'mounted' }
					: null
			)
		);
	});

	/** Keeps the keyboard where the person is looking when the list and the details swap places. */
	let last: string | null = null;
	$effect.pre(() => {
		const [now, before] = [open, last];
		last = now;
		const held = document.activeElement;
		if (!aside?.contains(held) || now === before) return;
		void tick().then(() => {
			if (
				editor.fresh ||
				(document.activeElement !== held && aside?.contains(document.activeElement))
			)
				return;
			const to = now
				? aside?.querySelector<HTMLElement>('.details:not([inert]) button')
				: aside?.querySelector<HTMLElement>(`[data-key="${CSS.escape(before ?? '')}"]`);
			to?.focus({ preventScroll: !!now });
		});
	});
</script>

<div class="page">
	<div class="stage" onpointerdowncapture={() => (flights.way = 'mark')}>
		<MapView {lab} {flights} {floor} cover={covering} />
		{#if !readonly}<Toolbar {lab} />{/if}
	</div>
	<aside
		aria-label="Details"
		bind:this={aside}
		onclickcapture={() => (flights.way = 'row')}
		{@attach (node) => {
			const measure = () => (covering = innerWidth - node.getBoundingClientRect().left);
			const watch = new ResizeObserver(measure);
			watch.observe(node);
			// Known before the map first frames anything.
			measure();
			return () => watch.disconnect();
		}}
	>
		<Clashes {lab} />
		<div class="panel">
			<!-- Kept while details are open, so its tab, search and scroll are as they were. -->
			<div class={['list', { behind: !listed }]} inert={!listed}>
				<Browser {lab} {flights} checks={at === '#check'} />
			</div>
			{#if only}
				{#key open}
					<div class="details" transition:fade={{ duration: still() ? 0 : 160 }}>
						<Inspector {lab} item={only} {flights} />
					</div>
				{/key}
			{:else if editor.selection.size > 1}
				<div class="details"><Selected {lab} /></div>
			{/if}
		</div>
	</aside>
	<Flight {flights} />
</div>

{#snippet preview()}
	{@const labs = [
		demoLab(['beacon b1']),
		demoLab([], { items: crowdedItems() }),
		demoLab(['beacon b1'], { readonly: true })
	]}
	{#each labs as one, i (i)}
		<div style="display: grid; block-size: 760px; margin: 0 -24px 24px"><Self lab={one} /></div>
	{/each}
{/snippet}

<style>
	.page {
		position: relative;
		display: grid;
		min-block-size: 0;
		min-inline-size: 0;
	}

	.stage {
		position: relative;
		display: grid;
		min-block-size: 0;
		container: map / inline-size;
	}

	aside {
		position: absolute;
		inset: 12px 12px 12px auto;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		inline-size: 364px;
		overflow: hidden;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.panel {
		display: grid;
		grid-row: 2;
		min-block-size: 0;
	}

	.panel > div {
		grid-area: 1 / 1;
		min-block-size: 0;
		min-inline-size: 0;
	}

	.details {
		z-index: 1;
		background: var(--surface);
	}

	.list {
		isolation: isolate;
		transition: visibility 0s;
	}

	/* It stays under the details until they have faded in, and keeps its places on the page. */
	.behind {
		visibility: hidden;
		transition-delay: 160ms;
	}

	@media (max-width: 800px) {
		.page {
			grid-template-rows: minmax(0, 1fr) 44dvh;
		}

		.page:has(.list:not(.behind) :global(.attention)) {
			grid-template-rows: minmax(0, 1fr) 62dvh;
		}

		aside {
			position: relative;
			inset: auto;
			inline-size: auto;
			border-block-start: 1px solid var(--border);
			border-radius: 0;
			box-shadow: none;
		}
	}
</style>
