<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import Frame from './Frame.svelte';
	import Go from './Go.svelte';
	import Self from './Card.svelte';
	import Rolling from './Rolling.svelte';
	import type { LookName } from './looks.ts';

	interface Props {
		look: LookName;
		title: string;
		/** A few words after the title. */
		note?: string;
		/** What a click anywhere opens. */
		page:
			| '/lab'
			| '/(site)/app'
			| '/(site)/app/services'
			| '/(site)/app/crashes'
			| '/(site)/app/installs'
			| '/(site)/app/actions'
			| '/(site)/app/announcements'
			| '/(site)/pulls'
			| '/(site)/activity'
			| '/(site)/people';
		/** The part of that page. */
		part?: string;
		/** Right after the title. */
		mark?: Snippet;
		/** On the right, before the arrow. */
		aside?: Snippet;
		children: Snippet;
	}

	/** A card with a title that opens the page with all of it. */
	let { look, title, note, page, part, mark, aside, children }: Props = $props();

	const id = $props.id();
</script>

<Frame {look} opens aria-labelledby={id}>
	<header>
		<h2 {id}><a class="whole" href="{resolve(page)}{part ? `#${part}` : ''}">{title}</a></h2>
		{@render mark?.()}
		{#if note}<span class="note figures"><Rolling text={note} /></span>{/if}
		<span class="aside">{@render aside?.()}<Go /></span>
	</header>
	{@render children()}
</Frame>

{#snippet preview()}
	<div style="inline-size: 420px">
		<Self look="pulls" title="Pull requests" note="15 open, 6 ready" page="/(site)/pulls">
			<p>What matters most of it.</p>
		</Self>
	</div>
{/snippet}

<style>
	header {
		display: flex;
		align-items: center;
		gap: 10px;
		min-inline-size: 0;
	}

	h2 {
		flex: none;
		font: var(--type-title-s);
		font-size: 1.0625rem;
	}

	.note {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.aside {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-inline-start: auto;
	}
</style>
