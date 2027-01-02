<script lang="ts">
	import IconArrowRight from '~icons/ph/arrow-right';
	import { session } from '#lib/data/session.svelte.ts';
	import { entryName, groupName } from '#lib/features/calendars/labels.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { entrySwatch, type CalendarGroupNode } from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { fadeOverflow } from '#lib/ui/fadeOverflow.ts';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import { links } from '../links.ts';
	import { inProgressSwatch } from '../palette.ts';
	import BusyLegend from './BusyLegend.svelte';

	interface Props {
		manager: CalendarsManager;
		/** How many events of each feed the month shows. */
		counts: ReadonlyMap<string, number>;
		/** False when no library account is linked, which the seats need: a link says so. */
		libraryLinked?: boolean | undefined;
	}

	let { manager, counts, libraryLinked }: Props = $props();

	/* A career's or an external calendar's feeds stand after its name, said once; the account's own need none. */
	const groups = $derived.by(() => {
		const tree = manager.tree;
		const account = session.current?.account.displayName ?? '';
		const nodes: CalendarGroupNode[] = [...tree.account.careers, tree.account, ...tree.calendars];
		return nodes
			.filter((node) => node.entries.length > 0)
			.map((node) => ({
				id: node.id,
				entries: node.entries,
				owner: node.kind === 'account' ? undefined : groupName(node, account),
				/* A career's is its programme as Esse3 names it; a calendar's, what its owner typed. */
				ownerLang: node.kind === 'career' ? 'it' : ''
			}));
	});
</script>

<!-- Under the month grid, where the side column folds away: one chip per feed shows or hides it. -->
{#if manager.loaded}
	<div class="bar">
		<div class="chips" role="group" aria-label={m.calendars_title()} {@attach fadeOverflow}>
			{#each groups as { id, entries, owner, ownerLang } (id)}
				<div class="group" role="group" aria-label={owner}>
					{#if owner}<span class="owner" lang={ownerLang} aria-hidden="true">{owner}</span>{/if}
					{#each entries as entry (entry.id)}
						{@const swatch = entrySwatch(entry)}
						<span
							class={['tint', { 'calendar-swatch': swatch !== null }]}
							style:--sw-h={swatch?.hue}
							style:--sw-c={swatch?.chroma}
						>
							<FilterChip
								label={entryName(entry)}
								selected={entry.visible}
								count={entry.visible ? counts.get(entry.id) : undefined}
								onchange={(visible) => manager.setVisible([entry.id], visible)}
							/>
						</span>
					{/each}
				</div>
			{/each}
		</div>
		<div class="meta">
			<BusyLegend variant="wide" />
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
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
	}

	.chips {
		display: flex;
		align-items: center;
		gap: var(--sp-4);
		overflow-x: auto;
		/* The chips' room for a finger, 2 to 6px below them: a finger drawn up scrolled the row by that, and nothing else. */
		overflow-y: hidden;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
		mask-image: linear-gradient(
			to right,
			transparent,
			black var(--fade-start, 0px),
			black calc(100% - var(--fade-end, 0px)),
			transparent
		);
	}

	.chips::-webkit-scrollbar {
		display: none;
	}

	.group {
		flex: none;
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.owner {
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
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
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2) var(--sp-5);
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
