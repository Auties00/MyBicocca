<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Present } from '@mybicocca/lab-server/protocol';
	import { MediaQuery } from 'svelte/reactivity';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { DEMO_PEOPLE, DEMO_PROFILES, demoLab } from './demo.ts';
	import Face from './Face.svelte';
	import Self from './Here.svelte';
	import { floorOf, titleOf } from './items.ts';
	import type { Lab } from './lab.ts';

	interface Props {
		lab: Lab;
		/** How many pictures fit before the rest become a number. */
		most?: number;
		/** Opens the map, if another page is open. */
		onmap?: () => void;
		/** Opens the list of phones. */
		onphones?: () => void;
		/** Opens this person's own profile. */
		onme?: () => void;
	}

	let { lab, most = 5, onmap, onphones, onme }: Props = $props();

	const { venue, editor, me } = $derived(lab);
	const id = $props.id();
	/** Fingers get the whole list instead: the pictures are too small to hit, and have no tooltip. */
	const touch = new MediaQuery('(pointer: coarse)');

	let list = $state<HTMLElement>();

	const nameOf = (p: Present) => (p.kind === 'person' ? venue.nameOf(p.id) : p.name);

	/** Where they are, in words. */
	function whereabouts(p: Present): string {
		if (p.kind === 'device') return 'Connected. Open Phones';
		if (p.id === me.id) return 'Change your name or picture';
		if (!p.at) return 'Not on the map now';
		const item = p.at.item ? venue.find(p.at.item) : undefined;
		if (!item || item.kind === 'floor') return `On floor ${p.at.floor}`;
		const floor = floorOf(item);
		return `Has ${titleOf(item)} open${floor ? `, on floor ${floor}` : ''}`;
	}

	const about = (p: Present) => `${nameOf(p)}${p.id === me.id ? ' (you)' : ''}\n${whereabouts(p)}`;
	const reachable = (p: Present) => p.kind === 'device' || p.id === me.id || !!p.at;

	function goTo(p: Present): void {
		if (!reachable(p)) return;
		list?.hidePopover();
		if (p.kind === 'device') {
			onphones?.();
			return;
		}
		if (p.id === me.id) {
			onme?.();
			return;
		}
		editor.visited = { who: p.id, at: p.at! };
		onmap?.();
	}

	/** Me first, then the other people, then the phones. */
	const here = $derived(
		venue.people.toSorted((a, b) => {
			const rank = (p: Present) => (p.id === me.id ? 0 : p.kind === 'person' ? 1 : 2);
			return rank(a) - rank(b);
		})
	);
	const alone = $derived(here.length === 1 && here[0].id === me.id);
	const shown = $derived(here.length > most ? here.slice(0, most - 1) : here);
	const rest = $derived(here.slice(shown.length));
</script>

{#snippet faces()}
	{#each shown as p (p.id)}
		{#if touch.current}
			<span class="one"><Face {lab} who={p} /></span>
		{:else}
			<button
				class="one"
				aria-label={about(p).replace('\n', '. ')}
				aria-disabled={!reachable(p)}
				onclick={() => goTo(p)}
				{@attach tooltip(() => ({ text: about(p), side: 'bottom' }))}
			>
				<Face {lab} who={p} />
			</button>
		{/if}
	{/each}
{/snippet}

{#if venue.link === 'live' && here.length > 0}
	<div class="here">
		{#if alone}<span class="alone">Only you</span>{/if}
		{#if touch.current}
			<button class="stack" popovertarget="{id}-list" aria-label="Who is here: {here.length}">
				{@render faces()}
				{#if rest.length > 0}<span class="one more">+{rest.length}</span>{/if}
			</button>
		{:else}
			<div class="stack" role="group" aria-label="Who is here">
				{@render faces()}
				{#if rest.length > 0}
					<button
						class="one more"
						popovertarget="{id}-list"
						aria-label="{rest.length} more"
						{@attach tooltip(() => ({ text: rest.map(nameOf).join('\n'), side: 'bottom' }))}
					>
						+{rest.length}
					</button>
				{/if}
			</div>
		{/if}
		<div id="{id}-list" popover class="list pops" bind:this={list}>
			<h2>Here now</h2>
			<ul role="list">
				{#each here as p (p.id)}
					<li>
						<button class="row" disabled={!reachable(p)} onclick={() => goTo(p)}>
							<Face {lab} who={p} />
							<span>
								<b>{nameOf(p)}{p.id === me.id ? ' (you)' : ''}</b>
								<small>{whereabouts(p)}</small>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	</div>
{/if}

{#snippet preview()}
	{@const everyone = DEMO_PROFILES.map((p) => ({
		kind: 'person',
		id: p.email,
		name: p.email,
		at: null
	}))}
	{@const phones = ['A', 'B'].map((n) => ({ kind: 'device', id: n, name: `Phone ${n}`, at: null }))}
	{@const crowd = demoLab([], { people: [...everyone, ...phones] as Present[] })}
	<div style="display: flex; flex-wrap: wrap; gap: 48px; min-block-size: 40px">
		<Self lab={demoLab([], { people: DEMO_PEOPLE.slice(1, 2) })} />
		<Self lab={demoLab()} />
		<Self lab={crowd} most={6} />
		<Self lab={crowd} most={3} />
	</div>
{/snippet}

<style>
	.here {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.alone {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.stack {
		display: flex;
		align-items: center;
		min-block-size: 40px;
		padding-inline: 4px;
		border-radius: 20px;
		anchor-name: --here;
	}

	/* The ring is the bar's own colour, so overlapping pictures stay apart. */
	.one {
		position: relative;
		display: grid;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--surface);
		transition: translate 140ms var(--ease-out);
	}

	.one:has(> :global(.device)) {
		--shape-ring: var(--surface);
		box-shadow: none;
	}

	.one + .one {
		margin-inline-start: -7px;
	}

	button.one:is(:hover, :focus-visible) {
		z-index: 1;
	}

	button.one:hover:not([aria-disabled='true']) {
		translate: 0 -2px;
	}

	[aria-disabled='true'] {
		cursor: default;
	}

	.more {
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		background: var(--surface-hover);
		color: var(--text);
		font: var(--type-label);
	}

	.list {
		position: fixed;
		position-anchor: --here;
		position-area: block-end span-inline-start;
		inset: auto;
		inline-size: max-content;
		max-inline-size: calc(100vw - 16px);
		max-block-size: 60dvh;
		margin: 8px 0 0;
		padding: 14px 16px;
		overflow-y: auto;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui);
	}

	h2 {
		margin-block-end: 10px;
		font: var(--type-title-s);
	}

	ul {
		display: grid;
		margin-inline: -8px;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 48px;
		padding: 5px 8px;
		border-radius: var(--r-xs);
		text-align: start;
	}

	.row:hover:not(:disabled) {
		background: var(--surface-hover);
	}

	.row:disabled {
		cursor: default;
	}

	.row > span:last-child {
		display: grid;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	b {
		font-weight: 500;
	}

	small {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	@media (prefers-reduced-motion: reduce) {
		.one {
			transition: none;
		}
	}
</style>
