<script lang="ts">
	import { calendarName, type CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import type { CalendarId } from '#lib/features/calendars/model.ts';
	import { calendarSwatch } from '#lib/features/calendars/sections.ts';
	import { m } from '#lib/paraglide/messages.js';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import { inProgressSwatch } from '../palette.ts';

	interface Props {
		manager: CalendarsManager;
		/** How many events of each calendar the month shows. */
		counts: ReadonlyMap<CalendarId, number>;
	}

	let { manager, counts }: Props = $props();
</script>

<!-- Under the month grid, where the side column folds away: one chip per calendar shows or hides it. -->
{#if manager.loaded}
	<div class="chips" role="group" aria-label={m.calendars_title()}>
		{#each manager.catalog.calendars as entry (entry.id)}
			{@const swatch = calendarSwatch(entry)}
			<span
				class={['tint', { 'calendar-swatch': swatch !== null }]}
				style:--sw-h={swatch?.hue}
				style:--sw-c={swatch?.chroma}
			>
				<FilterChip
					label={calendarName(entry)}
					selected={entry.visible}
					count={entry.visible ? counts.get(entry.id) : undefined}
					onchange={(visible) => manager.setVisible([entry.id], visible)}
				/>
			</span>
		{/each}
		<span class="key">
			<span
				class="calendar-swatch dot"
				aria-hidden="true"
				style:--sw-h={inProgressSwatch.hue}
				style:--sw-c={inProgressSwatch.chroma}
			></span>
			{m.calendar_in_progress()}
		</span>
	</div>
{/if}

<style>
	.chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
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

	.key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-inline-start: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.dot {
		inline-size: 12px;
		block-size: 12px;
		border-radius: 4px;
		background: var(--sw-container);
		box-shadow: inset 3px 0 0 var(--sw-accent);
	}
</style>
