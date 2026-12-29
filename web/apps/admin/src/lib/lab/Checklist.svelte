<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { attention } from './attention.ts';
	import { byFloor, listTitle, taskFor, whereabouts, type Entry } from './checklist.ts';
	import Self from './Checklist.svelte';
	import { demoLab } from './demo.ts';
	import { titleOf } from './items.ts';
	import type { Lab } from './lab.ts';

	interface Props {
		lab: Lab;
		entries: readonly Entry[];
		/** What the list was narrowed down to, if it was. */
		only?: string;
		/** Shows it on the page, where a preview wants it. */
		seen?: boolean;
	}

	/** What is printed instead of the page while this is there. */
	let { lab, entries, only, seen = false }: Props = $props();

	/** The page itself is as high as the window and cuts off the rest, so the sheet goes beside it. */
	function outside(node: HTMLElement) {
		if (seen) return;
		document.body.append(node);
		return () => node.remove();
	}
</script>

<article class={['sheet', { seen }]} {@attach outside}>
	<h1>{listTitle(lab.building)}</h1>
	<p>
		{entries.length === 1 ? '1 beacon' : `${entries.length} beacons`}{only ? `, only: ${only}` : ''}
	</p>
	{#each byFloor(entries, lab.venue) as [title, on] (title)}
		<section>
			<h2>{title} <small>{on.length}</small></h2>
			<ul>
				{#each on as { beacon, concerns } (beacon.id)}
					<li>
						<span class="box"></span>
						<div>
							<h3>{titleOf(beacon)}</h3>
							<p>{whereabouts(beacon)}</p>
						</div>
						<div>
							{#each concerns as c (c.what)}<p>{taskFor(c)}</p>{/each}
						</div>
						<span class="note"></span>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</article>

{#snippet preview()}
	{@const demo = demoLab()}
	<Self
		seen
		lab={demo}
		entries={attention(demo.venue.items.beacon.values(), demo.venue.readings)}
	/>
{/snippet}

<style>
	.sheet {
		display: none;
		color: #000;
		background: #fff;
		font:
			400 10.5pt / 1.4 'Lab Roboto',
			Roboto,
			sans-serif;
	}

	.seen {
		display: block;
		max-inline-size: 760px;
		padding: 32px;
	}

	h1 {
		font:
			700 17pt / 1.25 'Lab Roboto',
			Roboto,
			sans-serif;
	}

	h2 {
		padding-block: 16pt 5pt;
		border-block-end: 1.2pt solid #000;
		font:
			700 12.5pt / 1.3 'Lab Roboto',
			Roboto,
			sans-serif;
		break-after: avoid;
	}

	small {
		font-weight: 400;
	}

	h3 {
		font:
			700 10.5pt / 1.4 'Lab Roboto',
			Roboto,
			sans-serif;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: 11pt 28% 38% 1fr;
		gap: 10pt;
		padding-block: 6pt;
		border-block-end: 0.5pt solid #999;
		break-inside: avoid;
		overflow-wrap: anywhere;
	}

	/* A border, because backgrounds are usually not printed. */
	.box {
		inline-size: 11pt;
		block-size: 11pt;
		margin-block-start: 1.5pt;
		border: 1.2pt solid #000;
		border-radius: 1.5pt;
	}

	/* Room to write. */
	.note {
		align-self: end;
		border-block-end: 0.5pt dotted #777;
	}

	@page {
		margin: 14mm;
	}

	@media print {
		.sheet {
			display: block;
		}

		:global(body:has(> .sheet) > :not(.sheet)) {
			display: none !important;
		}

		:global(body:has(> .sheet)) {
			min-block-size: 0;
			background: #fff;
		}
	}
</style>
