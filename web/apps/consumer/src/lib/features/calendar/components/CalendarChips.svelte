<script lang="ts">
	import { on } from 'svelte/events';
	import IconArrowRight from '~icons/ph/arrow-right';
	import { session } from '#lib/data/session.svelte.ts';
	import { entryName, groupName } from '#lib/features/calendars/labels.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { entrySwatch, type CalendarGroupNode } from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import { links } from '../links.ts';
	import { inProgressSwatch } from '../palette.ts';

	interface Props {
		manager: CalendarsManager;
		/** How many events of each feed the month shows. */
		counts: ReadonlyMap<string, number>;
		/** False when no library account is linked, which the seats need: a link says so. */
		libraryLinked?: boolean | undefined;
	}

	let { manager, counts, libraryLinked }: Props = $props();

	let strip = $state<HTMLElement>();
	let fadeStart = $state(false);
	let fadeEnd = $state(false);

	/* A career's or an external calendar's feeds carry its name; the account's own need none. */
	const chips = $derived.by(() => {
		const tree = manager.tree;
		const account = session.current?.account.displayName ?? '';
		const nodes: CalendarGroupNode[] = [...tree.account.careers, tree.account, ...tree.calendars];
		return nodes.flatMap((node) =>
			node.entries.map((entry) => ({
				entry,
				label: entryName(entry),
				owner: node.kind === 'account' ? undefined : groupName(node, account),
				/* A career's is its programme as Esse3 names it; a calendar's, what its owner typed. */
				ownerLang: node.kind === 'career' ? 'it' : ''
			}))
		);
	});

	function updateFade(element: HTMLElement) {
		const max = element.scrollWidth - element.clientWidth;
		fadeStart = max > 2 && element.scrollLeft > 2;
		fadeEnd = max > 2 && element.scrollLeft < max - 2;
	}

	$effect(() => {
		void chips.length;
		if (strip) updateFade(strip);
	});

	/* Keeps the strip on one calm row: fades whichever edge overflows and lets a wheel pan it. */
	function trackOverflow(element: HTMLElement) {
		const update = () => updateFade(element);
		const observer = new ResizeObserver(update);
		observer.observe(element);
		const offScroll = on(element, 'scroll', update, { passive: true });
		const offWheel = on(
			element,
			'wheel',
			(event) => {
				if (element.scrollWidth <= element.clientWidth + 2) return;
				if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
				event.preventDefault();
				element.scrollLeft += event.deltaY;
			},
			{ passive: false }
		);
		update();
		return () => {
			observer.disconnect();
			offScroll();
			offWheel();
		};
	}
</script>

<!-- Under the month grid, where the side column folds away: one chip per feed shows or hides it. -->
{#if manager.loaded}
	<div class="bar">
		<div
			class={['chips', { 'fade-start': fadeStart, 'fade-end': fadeEnd }]}
			role="group"
			aria-label={m.calendars_title()}
			bind:this={strip}
			{@attach trackOverflow}
		>
			{#each chips as { entry, label, owner, ownerLang } (entry.id)}
				{@const swatch = entrySwatch(entry)}
				<span
					class={['tint', { 'calendar-swatch': swatch !== null }]}
					style:--sw-h={swatch?.hue}
					style:--sw-c={swatch?.chroma}
				>
					<FilterChip
						{label}
						{owner}
						{ownerLang}
						selected={entry.visible}
						count={entry.visible ? counts.get(entry.id) : undefined}
						onchange={(visible) => manager.setVisible([entry.id], visible)}
					/>
				</span>
			{/each}
		</div>
		<div class="meta">
			<span class="key">
				<span
					class="calendar-swatch dot"
					aria-hidden="true"
					style:--sw-h={inProgressSwatch.hue}
					style:--sw-c={inProgressSwatch.chroma}
				></span>
				{m.calendar_in_progress()}
			</span>
			{#if libraryLinked === false}
				<a class="hint" href={links.library()}>
					{m.calendar_library_hint()}
					<IconArrowRight aria-hidden="true" />
				</a>
			{/if}
		</div>
	</div>
{/if}

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		min-inline-size: 0;
	}

	.chips {
		flex: 1;
		min-inline-size: 0;
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 6px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}

	.chips::-webkit-scrollbar {
		display: none;
	}

	.chips.fade-end {
		mask-image: linear-gradient(to right, black calc(100% - 28px), transparent);
	}

	.chips.fade-start {
		mask-image: linear-gradient(to right, transparent, black 28px);
	}

	.chips.fade-start.fade-end {
		mask-image: linear-gradient(
			to right,
			transparent,
			black 28px,
			black calc(100% - 28px),
			transparent
		);
	}

	.tint {
		display: contents;
	}

	/* A shown calendar's chip takes its colour; lessons keep the app's, being every colour at once. */
	.tint.calendar-swatch {
		--container: var(--sw-container);
		--container-hover: var(--sw-container-hover);
		--on-container: var(--sw-ink);
	}

	.meta {
		flex: none;
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	.key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
	}

	.hint {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 6px;
		border-radius: var(--r-2xs);
		color: var(--accent-text);
		font: var(--type-meta);
		font-size: 0.75rem;
		text-decoration: none;
		white-space: nowrap;
	}

	.hint :global(svg) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
	}

	@media (hover: hover) {
		.hint:hover {
			text-decoration: underline;
		}
	}

	.hint:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}

	.dot {
		inline-size: 12px;
		block-size: 12px;
		border-radius: 4px;
		background: var(--sw-container);
		box-shadow: inset 3px 0 0 var(--sw-accent);
	}
</style>
