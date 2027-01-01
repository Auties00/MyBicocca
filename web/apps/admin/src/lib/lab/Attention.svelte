<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconCheck from '~icons/material-symbols/check';
	import IconCopy from '~icons/material-symbols/content-copy-outline';
	import IconPrint from '~icons/material-symbols/print-outline';
	import Button from '#lib/ui/Button.svelte';
	import Wave from '#lib/ui/Wave.svelte';
	import type { Concern } from './attention.ts';
	import { attention, isPressing } from './attention.ts';
	import Self from './Attention.svelte';
	import BeaconFigure from './beacon/BeaconFigure.svelte';
	import Code from './beacon/Code.svelte';
	import type { Flights } from './beacon/flight.svelte.ts';
	import { asText, CONCERNS, wrongWith, type Entry } from './checklist.ts';
	import Checklist from './Checklist.svelte';
	import { crowdedItems, demoLab } from './demo.ts';
	import { keyOf } from './edits.ts';
	import { printOf, titleOf } from './items.ts';
	import type { Lab } from './lab.ts';

	interface Props {
		lab: Lab;
		entries: readonly Entry[];
		/** Takes a beacon from its row to its details and back. */
		flights?: Flights;
		onback: () => void;
	}

	let { lab, entries, flights, onback }: Props = $props();

	const { venue, editor, building } = $derived(lab);

	let wanted = $state<Concern['what'] | null>(null);
	let said = $state('');
	let printing = $state(false);

	const has = (e: Entry, what: Concern['what']) => e.concerns.some((c) => c.what === what);
	const kinds = $derived(
		CONCERNS.map(([what, name]) => ({
			what,
			name,
			count: entries.filter((e) => has(e, what)).length
		})).filter((k) => k.count > 0)
	);
	/** Forgotten once nothing of that kind is left. */
	const only = $derived(kinds.find((k) => k.what === wanted));
	const mounted = $derived(
		[...venue.items.beacon.values()].filter((b) => b.fields.status === 'mounted').length
	);
	const fine = $derived(mounted - entries.filter((e) => e.concerns.some(isPressing)).length);
	const shown = $derived(only ? entries.filter((e) => has(e, only.what)) : entries);
	/** The first of those that only miss details, if there are pressing ones above it. */
	const rest = $derived(only ? -1 : shown.findIndex((e) => !e.concerns.some(isPressing)));

	const small = (text: string) => text[0].toLowerCase() + text.slice(1);

	async function copy() {
		try {
			await navigator.clipboard.writeText(asText(shown, venue, building));
			said = 'Copied';
		} catch {
			said = "The browser didn't let it be copied";
		}
	}

	$effect(() => {
		if (!said) return;
		const timer = setTimeout(() => (said = ''), 2500);
		return () => clearTimeout(timer);
	});

	async function print() {
		printing = true;
		await tick();
		window.print();
	}
</script>

<svelte:window onafterprint={() => setTimeout(() => (printing = false), 500)} />

<div class="attention">
	<header>
		<Button variant="quiet" icon={IconBack} label="All beacons" onclick={onback} />
		<h3>Needs attention</h3>
		{#if shown.length > 0}
			<Button
				variant="quiet"
				icon={said === 'Copied' ? IconCheck : IconCopy}
				label="Copy as a checklist"
				tipSide="bottom"
				onclick={copy}
			/>
			<Button
				variant="quiet"
				icon={IconPrint}
				label="Print as a checklist"
				tipSide="bottom"
				onclick={print}
			/>
		{/if}
	</header>
	<p class={{ 'sr-only': !said }} role="status">{said}</p>

	{#if mounted > 0 && entries.length > 0}
		<div class="done">
			<p class="figures"><b>{fine} of {mounted}</b> have no problem</p>
			<Wave done={fine} all={mounted} label="Beacons without a problem" />
		</div>
	{/if}

	{#if kinds.length > 1}
		<div class="kinds" role="group" aria-label="Only this">
			<button class="m-filter" aria-pressed={!only} onclick={() => (wanted = null)}>
				All <span class="figures">{entries.length}</span>
			</button>
			{#each kinds as { what, name, count } (what)}
				<button
					class="m-filter"
					aria-pressed={only?.what === what}
					onclick={() => (wanted = only?.what === what ? null : what)}
				>
					{name} <span class="figures">{count}</span>
				</button>
			{/each}
		</div>
	{/if}

	<ul role="list">
		{#each shown as { beacon, concerns }, i (beacon.id)}
			{@const { floor } = beacon.fields}
			{@const [first, ...others] = concerns}
			{#if i > 0 && i === rest}
				<li class="divide">Only missing details <span class="figures">{shown.length - i}</span></li>
			{/if}
			<li>
				<button class="row" data-key={keyOf(beacon)} onclick={() => editor.show(keyOf(beacon))}>
					<span
						class={['picture', { away: flights?.aloft.has(`row ${beacon.id}`) }]}
						{@attach flights?.row(beacon.id)}
					>
						<BeaconFigure id={beacon.id} print={printOf(beacon)} size={50} />
					</span>
					<span class="what">
						<span class="name">
							{titleOf(beacon)}
							{#if beacon.fields.code}<Code code={beacon.fields.code} />{/if}
						</span>
						<small class={['main', { pressing: isPressing(first) }]}>{wrongWith(first)}</small>
						{#if others.length > 0}
							<small>Also {others.map((c) => small(wrongWith(c))).join(', ')}</small>
						{/if}
					</span>
					<span class="floor">{floor ? `Floor ${floor}` : 'No floor'}</span>
				</button>
			</li>
		{:else}
			<p>Nothing to check: no mounted beacon has a problem that anyone could see from here.</p>
		{/each}
	</ul>
</div>
{#if printing}<Checklist {lab} entries={shown} only={only?.name} />{/if}

{#snippet preview()}
	{@const hour = 3_600_000}
	{@const crowd = demoLab([], {
		items: crowdedItems(),
		readings: Array.from({ length: 90 }, (_, i) => ({
			beacon: `b${i + 1}`,
			battMv: i % 13 === 4 ? 2610 : 3100,
			seenAtMs: Date.now() - (i % 17 === 6 ? 130 : 1) * hour
		}))
	})}
	<div style="display: flex; flex-wrap: wrap; gap: 24px">
		{#each [demoLab(), crowd] as demo, i (i)}
			<div style="inline-size: 364px; block-size: 480px; overflow-y: auto; padding: 0 10px">
				<Self
					lab={demo}
					entries={attention(demo.venue.items.beacon.values(), demo.venue.readings)}
					onback={() => undefined}
				/>
			</div>
		{/each}
		<div style="inline-size: 364px">
			<Self lab={demoLab()} entries={[]} onback={() => undefined} />
		</div>
	</div>
{/snippet}

<style>
	header {
		position: sticky;
		inset-block-start: -4px;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 2px;
		margin-inline: -4px;
		padding-block: 8px 4px;
		background: var(--surface);
	}

	h3 {
		flex: 1;
		padding-inline-start: 4px;
		font: var(--type-title-s);
	}

	p {
		padding: 8px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.done {
		display: grid;
		gap: 4px;
		padding: 2px 8px 10px;
	}

	.done p {
		padding: 0;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 4px 4px 8px;
	}

	li {
		content-visibility: auto;
		contain-intrinsic-size: auto 62px;
	}

	.divide {
		padding: 16px 8px 6px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		contain-intrinsic-size: auto 42px;
	}

	.divide span {
		font: var(--type-meta);
	}

	.row {
		display: flex;
		align-items: start;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 48px;
		padding: 6px 10px 8px 6px;
		border-radius: var(--r-sm);
		text-align: start;
	}

	.row:hover {
		--halo: var(--halo-hover);
		--halo-line: var(--halo-hover-line);
		background: var(--surface-hover);
	}

	.row:focus-visible {
		outline-offset: -2px;
	}

	.picture {
		display: grid;
	}

	.away {
		visibility: hidden;
	}

	.what {
		flex: 1;
		display: grid;
		min-inline-size: 0;
		padding-block-start: 1px;
		overflow-wrap: anywhere;
	}

	.name {
		display: flex;
		align-items: center;
		gap: 7px;
		font: var(--type-ui-strong);
	}

	small,
	.floor {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.main {
		color: var(--text);
	}

	.pressing {
		color: var(--warning);
		font-weight: 500;
	}

	.floor {
		flex: none;
		padding-block-start: 3px;
	}

	@media (pointer: coarse) {
		.kinds {
			flex-wrap: nowrap;
			margin-inline: -10px;
			padding-inline: 14px;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.kinds button {
			flex: none;
		}
	}
</style>
