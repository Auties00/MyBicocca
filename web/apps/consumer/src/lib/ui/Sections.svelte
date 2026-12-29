<script lang="ts" module>
	import type { Snippet } from 'svelte';

	/** One of a page's sections: what is current (to pay, upcoming) or its history. */
	export interface Section {
		/** Stable: it names the section in the address (`?view=`). */
		id: string;
		title: string;
		/** A line under the title, on screens that show every section. */
		caption?: string;
		/** How many items it holds, shown in its switch; undefined while they load. */
		count?: number;
		content: Snippet;
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { compact, printed } from './media.ts';
	import SectionHeader from './SectionHeader.svelte';
	import Tabs from './Tabs.svelte';

	interface Props {
		sections: readonly Section[];
		/** Accessible name of the switch between the sections, on phones. */
		label: string;
		/** Two sections side by side where the page is wide (a list beside its history). */
		beside?: boolean;
	}

	let { sections, label, beside = false }: Props = $props();

	/*
	 * Every service splits what needs the student now from what is done the same way. A phone
	 * shows one at a time, under tabs that count each (the course page's tabs), rather than a scroll that runs from
	 * one into the other; wider screens show them all, each under its heading, one under the
	 * other or, on a wide page, side by side. The section open on a phone lives in the address,
	 * so Back from an item opened in it comes back to it.
	 */
	const VIEW_PARAM = 'view';
	const ids = $props.id();

	/* Until the student picks one: the first section with something in it. */
	const fallback = $derived(
		sections.find((section) => (section.count ?? 1) > 0)?.id ?? sections[0]?.id
	);
	let picked = $state<string | null>(untrack(() => page.url.searchParams.get(VIEW_PARAM)));
	const open = $derived(
		sections.some((section) => section.id === picked) ? (picked as string) : fallback
	);

	const items = $derived(
		sections.map((section) => ({ value: section.id, label: section.title, count: section.count }))
	);

	function pick(id: string) {
		picked = id;
		const url = new URL(page.url.href);
		url.searchParams.set(VIEW_PARAM, id);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
		replaceState(url, page.state);
	}
</script>

<!-- A sheet of paper has no tabs to press: it gets every section. -->
{#if compact.current && !printed.current && sections.length > 1}
	<div class="tabbed">
		<Tabs {items} value={open} {label} fill onchange={pick}>
			{#snippet panel(id)}
				{#each sections as section (section.id)}
					{#if section.id === id}
						<div class="section">
							{#if section.caption}<p class="caption">{section.caption}</p>{/if}
							{@render section.content()}
						</div>
					{/if}
				{/each}
			{/snippet}
		</Tabs>
	</div>
{:else}
	<div class={['sections', { beside: beside && sections.length === 2 }]}>
		{#each sections as section (section.id)}
			<section class="section" aria-labelledby="{ids}-{section.id}">
				<SectionHeader
					title={section.title}
					description={section.caption}
					id="{ids}-{section.id}"
				/>
				{@render section.content()}
			</section>
		{/each}
	</div>
{/if}

<style>
	.sections {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-6);
		min-inline-size: 0;
	}

	/* The tabs keep their own distance from what they show. */
	.tabbed {
		min-inline-size: 0;
	}

	.section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		min-inline-size: 0;
	}

	@container page (width >= 920px) {
		.beside {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
			column-gap: var(--sp-8);
		}
	}

	.caption {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}
</style>
