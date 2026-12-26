<script lang="ts">
	import IconUsers from '~icons/ph/users-three';
	import { formatDate, formatTime, formatTimeRange, formatWeekday } from '#lib/format/dates.ts';
	import { addDays, toJsDate, weekdayIndex, type IsoDate } from '#lib/format/days.ts';
	import { capitalize } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Select from '#lib/ui/Select.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { hourTicks, type CrowdingBucket, type CrowdingDay } from '../crowding.ts';
	import { crowdLabel } from '../format.ts';

	interface Props {
		/** Monday first; undefined while it loads. */
		week: readonly CrowdingDay[] | undefined;
		/** The day on the library's clock. */
		today: IsoDate;
	}

	let { week, today }: Props = $props();

	const gate = new LoadingGate(() => week === undefined);

	type Weekday = '0' | '1' | '2' | '3' | '4' | '5' | '6';
	const WEEKDAYS: readonly Weekday[] = ['0', '1', '2', '3', '4', '5', '6'];

	/* Follows today until the student picks a day. */
	let chosen = $state<Weekday>();
	const weekday = $derived(chosen ?? WEEKDAYS[weekdayIndex(today)]);
	const nameOf = (index: Weekday) =>
		formatWeekday(toJsDate(addDays(today, Number(index) - weekdayIndex(today))));
	const name = $derived(nameOf(weekday));

	const day = $derived(week?.[Number(weekday)]);
	const data = $derived(day?.state === 'data' ? day : undefined);
	const reading = $derived(data?.reading);
	/* The figure measured replaces the forecast of its half hour. */
	const valueAt = (index: number) =>
		data && (reading?.index === index ? reading.occupancy : data.buckets[index].occupancy);

	let picked = $state<number>();
	let calloutWidth = $state(0);
	const active = $derived(
		picked !== undefined && data && picked < data.buckets.length && valueAt(picked) != null
			? picked
			: reading?.index
	);
	const measured = $derived(active !== undefined && active === reading?.index);
	const activeValue = $derived(active === undefined ? undefined : valueAt(active));
	const activeBucket = $derived(active === undefined ? undefined : data?.buckets[active]);

	const at = (minutes: number) => formatTime(toJsDate(today, minutes));
	const range = (bucket: CrowdingBucket) =>
		formatTimeRange(toJsDate(today, bucket.start), toJsDate(today, bucket.end));
	const dateOf = (day: IsoDate) => formatDate(toJsDate(day), 'weekdayDayMonth').replace('.', '');
	const readingText = $derived.by(() => {
		if (!data || !reading) return '';
		const time = at(reading.minutes);
		return reading.live
			? m.library_crowding_live({ time })
			: m.library_crowding_read_at({
					day: data.today ? m.library_today().toLocaleLowerCase() : dateOf(data.source),
					time
				});
	});

	/* A forecast that is not today's own says of which day it is. */
	const source = $derived(
		data && (!data.today || data.source < today)
			? m.library_crowding_forecast_of({ date: dateOf(data.source) })
			: undefined
	);

	const summary = $derived(
		data?.peak
			? m.library_crowding_day_peak({ day: name, time: at(data.peak.start) })
			: m.library_crowding_day({ day: name })
	);
	const spoken = $derived.by(() => {
		if (!activeBucket || activeValue == null) return summary;
		const level = crowdLabel(activeValue);
		return measured
			? m.library_crowding_slot_live({ range: range(activeBucket), live: readingText, level })
			: m.library_crowding_slot({ range: range(activeBucket), level });
	});

	const ticks = $derived(data ? hourTicks(data.buckets) : []);
	const known = $derived(
		data ? data.buckets.flatMap((_, index) => (valueAt(index) == null ? [] : [index])) : []
	);

	function choose(value: Weekday) {
		chosen = value;
		picked = undefined;
	}

	/* A second press on the same bar goes back to now, or to nothing. */
	function press(index: number) {
		if (valueAt(index) == null) return;
		picked = index === picked || index === reading?.index ? undefined : index;
	}

	function keydown(event: KeyboardEvent) {
		const place = active === undefined ? -1 : known.indexOf(active);
		const next =
			event.key === 'ArrowRight' || event.key === 'ArrowUp'
				? Math.min(known.length - 1, place + 1)
				: event.key === 'ArrowLeft' || event.key === 'ArrowDown'
					? Math.max(0, place - 1)
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? known.length - 1
							: undefined;
		if (next === undefined) return;
		event.preventDefault();
		picked = known[next];
	}
</script>

<section class="card" aria-labelledby="library-crowding" aria-busy={week === undefined}>
	<header class="head">
		<span class="icon"><IconUsers aria-hidden="true" /></span>
		<h2 class="title" id="library-crowding">{m.library_crowding_title()}</h2>
		<div class="days">
			<Select
				label={m.library_crowding_select_day()}
				hideLabel
				options={WEEKDAYS.map((value) => ({ value, label: capitalize(nameOf(value)) }))}
				bind:value={() => weekday, choose}
			/>
		</div>
	</header>
	<p class="source">{source}</p>

	<!-- As tall for every day, whatever is known of it. -->
	<div class="stage">
		{#if !day}
			<div class="blank" aria-hidden="true">
				{#if gate.visible}<Skeleton variant="block" height="100%" />{/if}
			</div>
		{:else if !data}
			<p class="empty">
				{day.state === 'closed' ? m.library_closed() : m.library_crowding_unavailable()}
			</p>
		{:else}
			<div class="callout" aria-hidden="true">
				{#if activeBucket && activeValue != null && active !== undefined}
					<p
						class={{ live: measured && reading?.live }}
						style:--at={(active + 0.5) / data.buckets.length}
						style:--w="{calloutWidth}px"
						bind:offsetWidth={calloutWidth}
					>
						<strong>{measured ? readingText : range(activeBucket)}</strong>
						<span>{crowdLabel(activeValue)}</span>
					</p>
				{/if}
			</div>
			<div
				class="plot"
				role="slider"
				tabindex="0"
				aria-label={summary}
				aria-valuemin={0}
				aria-valuemax={data.buckets.length - 1}
				aria-valuenow={active ?? known[0] ?? 0}
				aria-valuetext={spoken}
				onkeydown={keydown}
			>
				<ol class="bars" aria-hidden="true">
					{#each data.buckets as bucket, index (bucket.start)}
						{@const value = valueAt(index)}
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
						<li
							class={[
								'bar',
								{
									none: value == null,
									live: reading?.live && index === reading.index,
									picked: index === picked,
									active: index === active
								}
							]}
							style:--h={(value ?? 0) / 100}
							onclick={() => press(index)}
						>
							<span class="fill"></span>
						</li>
					{/each}
				</ol>
			</div>
			<div class="axis" aria-hidden="true">
				{#each ticks as { index, time } (time)}
					<span style:--at={(index + 0.5) / data.buckets.length}>{at(time)}</span>
				{/each}
			</div>
		{/if}
	</div>
</section>

<style>
	.card {
		display: grid;
		gap: var(--sp-3);
		padding: var(--sp-4) var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
	}

	.icon {
		display: grid;
		flex: none;
		color: var(--text-muted);
	}

	.icon :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.title {
		flex: 1 1 6.5rem;
		min-inline-size: 0;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	/* Its line is there without it, so every day is as tall. */
	.source {
		min-block-size: 1.4em;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.days {
		flex: 0 1 8.75rem;
	}

	.stage {
		--callout: 2.5rem;
		--plot: 110px;
		--axis: 1.375rem;
		display: grid;
		align-content: center;
		block-size: calc(var(--callout) + var(--plot) + var(--axis));
	}

	.blank {
		block-size: 100%;
	}

	.empty {
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}

	.callout {
		position: relative;
		block-size: var(--callout);
	}

	/* Over its bar, and never past the chart's sides. */
	.callout p {
		position: absolute;
		inset-block-start: 0;
		left: clamp(0px, var(--at) * 100% - var(--w) / 2, 100% - var(--w));
		display: grid;
		justify-items: center;
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
	}

	.callout strong {
		color: var(--text);
		font: var(--type-label);
		font-variant-numeric: tabular-nums;
	}

	.callout .live strong {
		color: var(--accent-text);
	}

	.callout .live span {
		color: var(--text);
	}

	.plot {
		block-size: var(--plot);
		border-radius: var(--r-sm);
		outline-offset: 4px;
		touch-action: manipulation;
	}

	.bars {
		display: flex;
		block-size: 100%;
		margin: 0;
		padding: 0;
		border-block-end: 1px solid var(--hairline-strong);
		list-style: none;
	}

	/* The whole column takes the press. */
	.bar {
		position: relative;
		display: flex;
		flex: 1 1 0;
		align-items: flex-end;
		justify-content: center;
		min-inline-size: 0;
		cursor: pointer;
	}

	.fill {
		inline-size: 72%;
		max-inline-size: 16px;
		block-size: max(6px, calc(var(--h) * 92%));
		border-radius: 6px 6px 0 0;
		background: color-mix(in oklch, var(--accent) 38%, var(--surface));
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.bar:not(.none, .live, .picked):hover .fill {
			background: color-mix(in oklch, var(--accent) 60%, var(--surface));
		}
	}

	.none {
		cursor: default;
	}

	.none .fill {
		block-size: 3px;
		background: color-mix(in oklch, var(--text-muted) 22%, transparent);
	}

	.live .fill {
		background: var(--accent);
	}

	.picked .fill {
		background: var(--text);
	}

	/* From the bar up to what is said of it. */
	.active::before {
		content: '';
		position: absolute;
		inset-block: 0 calc(max(6px, var(--h) * 92%) + 4px);
		left: calc(50% - 1px);
		border-inline-start: 2px dotted var(--text-subtle);
	}

	.axis {
		position: relative;
		block-size: var(--axis);
		padding-block-start: 4px;
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.axis span {
		position: absolute;
		left: calc(var(--at) * 100%);
		transform: translateX(calc(var(--at) * -100%));
	}

	/* Every other hour, where they would run into each other. */
	:global(html[data-large-text]) .axis span:nth-child(even) {
		display: none;
	}

	/* The date and the time may take two lines: the text stands on its bar's line, and grows upwards. */
	:global(html[data-large-text]) .stage {
		--callout: 3.5rem;
	}

	:global(html[data-large-text]) .callout p {
		inset-block: auto 0;
		inline-size: max-content;
		max-inline-size: 100%;
		text-align: center;
		white-space: normal;
	}

	@media (forced-colors: active) {
		.fill {
			background: CanvasText;
		}

		.live .fill,
		.picked .fill {
			background: Highlight;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fill {
			transition: none;
		}
	}
</style>
