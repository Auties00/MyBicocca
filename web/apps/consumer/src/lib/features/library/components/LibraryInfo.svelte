<script lang="ts">
	import IconCaretDown from '~icons/ph/caret-down';
	import IconClock from '~icons/ph/clock';
	import IconEnvelope from '~icons/ph/envelope-simple';
	import IconGlobe from '~icons/ph/globe-simple';
	import IconMapPin from '~icons/ph/map-pin';
	import IconMapTrifold from '~icons/ph/map-trifold';
	import IconNavigation from '~icons/ph/navigation-arrow';
	import IconPhone from '~icons/ph/phone';
	import IconStairs from '~icons/ph/stairs';
	import type { AffluencesSite } from '@mybicocca/data-api/affluences';
	import { untrack } from 'svelte';
	import { findBuilding } from '#lib/features/map/catalog.ts';
	import { buildingHref } from '#lib/features/map/links.ts';
	import { formatTimeRange, formatWeekday } from '#lib/format/dates.ts';
	import { toJsDate, type IsoDate } from '#lib/format/days.ts';
	import { capitalize } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { expanded } from '#lib/ui/media.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { ExternalHref } from '#lib/ui/types.ts';
	import { buildingLine, libraryBuilding, libraryWebsite } from '../catalog.ts';
	import { statusChangeLabel } from '../format.ts';
	import { cleanAddress, phoneText, type DayHours, type LiveStatus } from '../model.ts';

	interface Props {
		siteId: string;
		/** The site's own page; undefined when it could not be read. */
		site: AffluencesSite | undefined;
		/** The site's page is still on its way. */
		loading: boolean;
		status: LiveStatus | undefined;
		/** The opening hours of the next seven days. */
		days: readonly DayHours[] | undefined;
		/** Some of them could not be loaded: said where a day is missing. */
		hoursFailed: boolean;
		onhours: () => Promise<unknown>;
		/** The day on the library's clock. */
		today: IsoDate;
		/** The building of the listing, until the site tells. */
		place: string | null | undefined;
	}

	let { siteId, site, loading, status, days, hoursFailed, onhours, today, place }: Props = $props();

	/* Wide pages have the room to show the week from the start. */
	let open = $state(untrack(() => expanded.current));
	const gate = new LoadingGate(() => loading);

	const change = $derived(status && statusChangeLabel(status, today));
	const address = $derived(cleanAddress(site?.address ?? null));
	/* Phones have no line under the title to say it. */
	const where = $derived(buildingLine({ id: siteId, place: place ?? null }));
	const reference = $derived(libraryBuilding(siteId, place ?? null));
	const building = $derived(reference ? findBuilding(reference) : undefined);
	const directions = $derived(
		site?.latitude != null && site.longitude != null
			? (`https://www.google.com/maps/dir/?api=1&destination=${site.latitude},${site.longitude}` as ExternalHref)
			: undefined
	);
	const website = $derived(libraryWebsite(siteId, site?.websiteUrl));

	let retrying = $state(false);
	async function retry() {
		retrying = true;
		try {
			await onhours();
		} finally {
			retrying = false;
		}
	}

	const hoursOf = (day: IsoDate, ranges: { open: number; close: number }[]) =>
		ranges.length === 0
			? m.library_closed()
			: ranges
					.map((range) => formatTimeRange(toJsDate(day, range.open), toJsDate(day, range.close)))
					.join(', ');
</script>

{#snippet state()}
	{#if status}
		<span class={['state', { open: status.open }]}>
			{status.open ? m.library_open() : m.library_closed()}</span
		>{#if change}&nbsp;· {change}{/if}
	{:else}
		{m.library_opening_hours()}
	{/if}
{/snippet}

{#if loading}
	<div class="card placeholder" aria-hidden="true">
		{#if gate.visible}
			{#each ['60%', '85%', '35%', '45%', '50%'] as width (width)}<Skeleton {width} />{/each}
		{/if}
	</div>
{:else}
	<section class="card" aria-labelledby="library-info">
		<h2 class="sr-only" id="library-info">{m.library_info()}</h2>
		<dl class="facts">
			{#if status || days?.length || hoursFailed}
				<div class="fact">
					<dt>
						<IconClock aria-hidden="true" /><span class="sr-only">{m.library_opening_hours()}</span>
					</dt>
					<dd>
						{#if days?.length}
							<button
								class="hours-toggle"
								type="button"
								aria-expanded={open}
								aria-controls="library-hours"
								onclick={() => (open = !open)}
							>
								<span>{@render state()}</span>
								<IconCaretDown class={open ? 'turned' : undefined} aria-hidden="true" />
							</button>
							<ul class="days" id="library-hours" hidden={!open} role="list">
								{#each days as day (day.day)}
									<li class={['day', { today: day.today }]}>
										<span>{capitalize(formatWeekday(toJsDate(day.day)))}</span>
										<span class="hours">{hoursOf(day.day, day.ranges)}</span>
									</li>
								{/each}
							</ul>
						{:else if status}
							<span>{@render state()}</span>
						{/if}
						{#if hoursFailed && (days?.length ?? 0) < 7}
							<span>{m.library_hours_failed()}</span>
							<span class="links">
								<Button size="sm" loading={retrying} onclick={retry}>{m.common_retry()}</Button>
							</span>
						{/if}
					</dd>
				</div>
			{/if}
			{#if address}
				<div class="fact">
					<dt>
						<IconMapPin aria-hidden="true" /><span class="sr-only">{m.library_address()}</span>
					</dt>
					<dd>
						<span>{address}</span>
						{#if building || directions}
							<span class="links">
								{#if building}
									<a href={buildingHref(building.code)}>
										<IconMapTrifold aria-hidden="true" />{m.library_show_on_map()}
									</a>
								{/if}
								{#if directions}
									<a href={directions} target="_blank" rel="external noopener noreferrer">
										<IconNavigation aria-hidden="true" />{m.library_directions()}
									</a>
								{/if}
							</span>
						{/if}
					</dd>
				</div>
			{/if}
			{#if where}
				<div class="fact">
					<dt><IconStairs aria-hidden="true" /><span class="sr-only">{m.library_floor()}</span></dt>
					<dd>{where}</dd>
				</div>
			{/if}
			{#if website}
				<div class="fact">
					<dt>
						<IconGlobe aria-hidden="true" /><span class="sr-only">{m.library_website()}</span>
					</dt>
					<dd>
						<a href={website.href} target="_blank" rel="external noopener noreferrer" translate="no"
							>{website.label}</a
						>
					</dd>
				</div>
			{/if}
			{#if site?.phone}
				<div class="fact">
					<dt><IconPhone aria-hidden="true" /><span class="sr-only">{m.library_phone()}</span></dt>
					<dd><a href="tel:{site.phone}" translate="no">{phoneText(site.phone)}</a></dd>
				</div>
			{/if}
			{#if site?.email}
				<div class="fact">
					<dt>
						<IconEnvelope aria-hidden="true" /><span class="sr-only">{m.library_email()}</span>
					</dt>
					<dd><a href="mailto:{site.email}" translate="no">{site.email}</a></dd>
				</div>
			{/if}
		</dl>
	</section>
{/if}

<style>
	.card {
		padding: var(--sp-2) var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.placeholder {
		display: grid;
		align-content: start;
		gap: var(--sp-5);
		min-block-size: 330px;
		padding-block: var(--sp-5);
	}

	.facts {
		display: grid;
		margin: 0;
	}

	.fact {
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr);
		align-items: start;
		gap: var(--sp-3);
		padding: 12px 0;
		border-block-start: 1px solid var(--hairline);
		font: var(--type-ui);
	}

	.fact:first-child {
		border-block-start: 0;
	}

	dt {
		padding-block-start: 1px;
		color: var(--text-muted);
	}

	dd {
		display: grid;
		gap: 6px;
		margin: 0;
		overflow-wrap: anywhere;
	}

	.state {
		color: var(--danger);
		font-weight: 600;
	}

	.state.open {
		color: var(--success);
	}

	/* The row itself opens the week: its whole width takes the press, on 44 px. */
	.hours-toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		min-block-size: 44px;
		margin-block: -12px;
		padding: 0;
		border: 0;
		border-radius: var(--r-sm);
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
		touch-action: manipulation;
	}

	.hours-toggle :global(svg) {
		flex: none;
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-subtle);
		transition: transform var(--dur-fast) var(--ease-out);
	}

	.hours-toggle :global(.turned) {
		transform: rotate(180deg);
	}

	.days {
		display: grid;
		gap: 10px;
		margin: 0;
		padding: 10px 0 4px;
		list-style: none;
	}

	.days[hidden] {
		display: none;
	}

	.day {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 2px var(--sp-3);
		color: var(--text-muted);
	}

	.today {
		color: var(--text);
		font-weight: 600;
	}

	.hours {
		font-variant-numeric: tabular-nums;
		text-align: end;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2) var(--sp-4);
	}

	a {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		gap: 6px;
		color: var(--accent-text);
		font-weight: 600;
		text-decoration: none;
	}

	a :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
		}
	}

	/* The hours go under the day. */
	:global(html[data-large-text]) .day {
		flex-wrap: wrap;
	}

	@media (prefers-reduced-motion: reduce) {
		.hours-toggle :global(svg) {
			transition: none;
		}
	}
</style>
