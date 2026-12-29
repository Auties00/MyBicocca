<script lang="ts">
	import IconBooks from '~icons/ph/books-duotone';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconMapPin from '~icons/ph/map-pin';
	import { now } from '#lib/data/clock.svelte.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { romeWallClock } from '#lib/format/rome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/ui/Card.svelte';
	import { buildingLine } from '../catalog.ts';
	import { statusChangeLabel } from '../format.ts';
	import { libraryHref } from '../links.ts';
	import { answeredAt, statusNow, toLiveStatus, type Library } from '../model.ts';
	import { refreshWhileVisible } from '../live.svelte.ts';
	import { liveDataQuery } from '../queries.ts';
	import CrowdingChairs from './CrowdingChairs.svelte';

	interface Props {
		library: Library;
		/** Images above the fold load at once. */
		eager?: boolean;
		/** When the listing came. */
		updatedAt: number | undefined;
	}

	let { library, eager = false, updatedAt }: Props = $props();

	/* The listing tells only open or closed; the live data adds when that changes. */
	const live = query(() => session.current && liveDataQuery(session.current, library.id));
	refreshWhileVisible(() => live.refresh());
	const wall = $derived(romeWallClock(now.current.getTime()));
	const answerOf = (at: number | undefined) =>
		at === undefined ? undefined : answeredAt(at, now.current.getTime());
	const answered = $derived(answerOf(live.updatedAt));
	const status = $derived(
		statusNow({ status: live.data && toLiveStatus(live.data), answered, now: wall })
	);
	/* An older listing tells nothing of now. */
	const listed = $derived(!answered?.live && answerOf(updatedAt)?.live ? library : undefined);
	const open = $derived(listed?.open ?? status?.open ?? null);
	const occupancy = $derived(listed ? listed.occupancy : (status?.occupancy ?? null));
	const change = $derived(
		status && status.open === open ? statusChangeLabel(status, wall.date) : null
	);

	/* The status and its time hold their place, and with large text their line. */
	const awaited = $derived(!status && !live.error);

	const building = $derived(buildingLine(library));

	let broken = $state(false);
	const openLabel = $derived(
		open === null
			? awaited
				? m.library_open()
				: null
			: open
				? m.library_open()
				: m.library_closed()
	);
</script>

<Card padding="none" href={libraryHref(library.id)}>
	<div class={['photo', { closed: open === false }]}>
		{#if library.picture && !broken}
			<img
				src={library.picture}
				alt=""
				width="640"
				height="320"
				loading={eager ? 'eager' : 'lazy'}
				decoding="async"
				onerror={() => (broken = true)}
			/>
		{:else}
			<span class="placeholder"><IconBooks aria-hidden="true" /></span>
		{/if}
	</div>
	<div class="body">
		<div class="now">
			<p class={['status', { awaited: open === null }]} aria-hidden={open === null || undefined}>
				{#if openLabel}
					<span class={['dot', { open }]} aria-hidden="true"></span>
					<span
						><span class={['state', { open }]}>{openLabel}</span>{#if change || awaited}<span
								class={{ awaited }}
								aria-hidden="true">&nbsp;·&nbsp;</span
							>{/if}</span
					>
					{#if change}
						<span class="change">{change}</span>
					{:else if awaited}
						<span class="change awaited" aria-hidden="true">
							{m.library_closes_at({ time: '00:00' })}
						</span>
					{/if}
				{/if}
			</p>
			<CrowdingChairs percent={open ? occupancy : null} />
		</div>
		<div class="text">
			<h2 class="name">{library.name}</h2>
			{#if building}
				<p class="place"><IconMapPin aria-hidden="true" /><span>{building}</span></p>
			{/if}
		</div>
		<IconCaretRight class="chevron" aria-hidden="true" />
	</div>
</Card>

<style>
	/* The card's body wrapper passes its shape down, for the photo to round its top corners with. */
	:global(.card > .body:has(> .photo)) {
		border-radius: inherit;
		corner-shape: inherit;
	}

	.photo {
		position: relative;
		aspect-ratio: 2 / 1;
		overflow: hidden;
		border-radius: inherit;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
		corner-shape: inherit;
		background: var(--surface-sunken);
	}

	/*
	 * Out of the box's own sizing: as tall as a box whose height comes from its shape, inside grids in
	 * grids, the picture was laid out again and again by WebKit, 0.4 s each time.
	 */
	img,
	.placeholder {
		position: absolute;
		inset: 0;
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	.placeholder {
		display: grid;
		place-items: center;
		background:
			radial-gradient(circle at 30% 20%, var(--container), transparent 60%), var(--surface-sunken);
		color: var(--accent-text);
	}

	.placeholder :global(svg) {
		inline-size: 40px;
		block-size: 40px;
	}

	/* A library that is shut steps back. */
	.closed img {
		filter: grayscale(1);
		opacity: 0.7;
	}

	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px var(--sp-3);
		padding: 14px 16px 16px;
	}

	.now {
		display: flex;
		grid-column: 1 / -1;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
	}

	/* No wider than the card: a column of its own size is as wide as the name's longest word. */
	.text {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		min-inline-size: 0;
	}

	.name {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: break-word;
	}

	.place {
		display: flex;
		align-items: flex-start;
		gap: 4px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	/* A building's name of one long word does not widen the page. */
	.place > span {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.place :global(svg) {
		flex: none;
		inline-size: 16px;
		block-size: 16px;
		margin-block-start: 1px;
	}

	.body > :global(.chevron) {
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-subtle);
	}

	/* Keeps its line until the listing says whether the library is open. */
	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		row-gap: 2px;
		min-block-size: 1.38em;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.dot {
		inline-size: 8px;
		block-size: 8px;
		margin-inline-end: 6px;
		border-radius: 50%;
		background: var(--danger);
	}

	.dot.open {
		background: var(--success);
	}

	.state {
		color: var(--danger);
		font-weight: 600;
	}

	.state.open {
		color: var(--success);
	}

	.change {
		font-variant-numeric: tabular-nums;
	}

	.awaited {
		visibility: hidden;
	}
</style>
