<script lang="ts">
	import IconArmchair from '~icons/ph/armchair';
	import IconBooks from '~icons/ph/books-duotone';
	import { Clock } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { romeWallClock } from '#lib/format/rome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { compact } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import { libraryLinks } from '../account.svelte.ts';
	import { buildingLine } from '../catalog.ts';
	import { crowdingHistory, crowdingWeek, dayForecast } from '../crowding.ts';
	import { bookHref, librariesHref, loginHref } from '../links.ts';
	import { refreshWhileVisible } from '../live.svelte.ts';
	import {
		answeredAt,
		bookableLibraries,
		cleanPlace,
		statusNow,
		toLiveStatus,
		weekAhead,
		weekHours
	} from '../model.ts';
	import { librariesQuery, liveDataQuery, siteQuery, weekTimetableQuery } from '../queries.ts';
	import CrowdingWeek from './CrowdingWeek.svelte';
	import Facilities from './Facilities.svelte';
	import LibraryInfo from './LibraryInfo.svelte';

	interface Props {
		siteId: string;
	}

	let { siteId }: Props = $props();

	const clock = new Clock(30_000);
	const libraries = query(() => session.current && librariesQuery(session.current));
	const live = query(() => session.current && liveDataQuery(session.current, siteId));
	const site = query(() => session.current && siteQuery(session.current, siteId));
	refreshWhileVisible(() => live.refresh());

	const card = $derived(
		libraries.data
			? bookableLibraries(libraries.data).find((item) => item.id === siteId)
			: undefined
	);
	const name = $derived(site.data?.primaryName.trim() || card?.name);
	/* Undefined until a listing or the site page tells; null once neither can. */
	const place = $derived(
		site.data
			? cleanPlace(site.data.secondaryName)
			: card
				? card.place
				: site.error
					? null
					: undefined
	);
	const picture = $derived(
		site.data
			? (site.data.pictures[0] ?? null)
			: card
				? card.picture
				: site.error
					? null
					: undefined
	);
	const missing = $derived(live.error?.kind === 'not_found' || site.error?.kind === 'not_found');

	const wall = $derived(romeWallClock(clock.now));
	const status = $derived(live.data ? toLiveStatus(live.data) : undefined);
	const answered = $derived(
		live.updatedAt === undefined ? undefined : answeredAt(live.updatedAt, clock.now)
	);
	/* Seven days from today reach into next week. */
	const weeks = [0, 1].map((offset) =>
		query(() => session.current && weekTimetableQuery(session.current, siteId, offset))
	);
	const days = $derived(
		weeks.every((week) => week.data || week.error)
			? weekAhead(
					weeks.flatMap((week) => (week.data ? weekHours(week.data) : [])),
					wall.date
				)
			: undefined
	);
	/* Affluences forecasts today alone: the other days are what the device saw on them. */
	const history = $derived.by(() => {
		void live.data;
		return crowdingHistory(siteId, wall.date);
	});
	const crowding = $derived(
		(live.data || live.error) && days
			? crowdingWeek({
					today: wall.date,
					now: wall.minutes,
					status,
					answered,
					forecast: live.data && dayForecast(live.data),
					hours: days,
					history
				})
			: undefined
	);
	/* Without an answer there is a week to show only if the device remembers some of it. */
	const crowdingKnown = $derived(
		live.data !== undefined || !live.error || history.some((item) => item !== undefined)
	);

	const link = $derived(session.current && libraryLinks.of(session.current.account));
	/* Until the link is read, the booking page finds out. */
	const canBook = $derived(link === undefined || link.auth !== undefined);
	const bookTarget = $derived(canBook ? bookHref(siteId) : loginHref(bookHref(siteId)));

	let broken = $state(false);
</script>

<svelte:head>
	<title>{name ? `${name} · ` : ''}{m.library_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet bookButton(size: 'md' | 'lg')}
	<Button variant="solid" {size} icon={IconArmchair} href={bookTarget}>
		{canBook ? m.library_book_seat() : m.library_verify_to_book()}
	</Button>
{/snippet}

<Page width="dashboard">
	<PageHeader
		title={name ?? m.library_title()}
		subtitle={place === undefined ? undefined : (buildingLine({ id: siteId, place }) ?? undefined)}
		back={{ href: librariesHref(), label: m.library_libraries_heading() }}
		loading={place === undefined && { eyebrow: false }}
	>
		{#snippet actions()}
			<!-- Phones have it in the dock, and a header with nothing to show takes no room. -->
			{#if !missing && !compact.current}{@render bookButton('md')}{/if}
		{/snippet}
	</PageHeader>

	{#if missing}
		<EmptyState
			size="page"
			icon={IconBooks}
			title={m.library_not_found_title()}
			body={m.library_not_found_body()}
		>
			{#snippet action()}
				<Button href={librariesHref()}>{m.library_all_libraries()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="layout">
			<div class="column">
				{#if picture === undefined}
					<div class="photo" aria-hidden="true"></div>
				{:else if picture && !broken}
					<img
						class="photo"
						src={picture}
						alt=""
						width="720"
						height="315"
						decoding="async"
						onerror={() => (broken = true)}
					/>
				{/if}

				<Facilities {siteId} />

				{#if live.error}
					<ErrorState
						variant={live.data ? 'stale' : undefined}
						title={live.data ? undefined : m.library_status_loading_failed()}
						message={errorMessage(live.error)}
						updatedAt={live.updatedAt ? new Date(live.updatedAt) : undefined}
						onretry={live.refresh}
						retrying={live.refreshing}
					/>
				{/if}
				{#if crowdingKnown}
					<CrowdingWeek week={crowding} today={wall.date} />
				{/if}
			</div>

			<div class="column">
				<LibraryInfo
					{siteId}
					site={site.data}
					loading={(!site.data && !site.error) || days === undefined}
					status={statusNow({ status, answered, hours: days, now: wall })}
					{days}
					hoursFailed={weeks.some((week) => week.error)}
					onhours={() => Promise.all(weeks.map((week) => week.refresh()))}
					today={wall.date}
					{place}
				/>
			</div>
		</div>

		<div class="dock">{@render bookButton('lg')}</div>
	{/if}
</Page>

<style>
	/* One column no wider than the page: an implicit one grows to the widest card's content. */
	.layout,
	.column {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: var(--sp-5);
		min-inline-size: 0;
	}

	/* Wide: what the library looks like and how busy it is, its hours and contacts beside them. */
	@container page (width >= 860px) {
		.layout {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
			column-gap: var(--sp-6);
		}
	}

	/* Phones: the booking button stays at hand above the tab bar, as Android pins it. */
	.dock {
		display: none;
	}

	@media (width < 600px) {
		.dock {
			/*
			 * What it leaves of the page between the bars, under 160px of which it isn't pinned: on a
			 * phone on its side it would cover the links it floats over. Then the inset is far below the
			 * window, where nothing sticks, and the button keeps its place at the page's end.
			 */
			--spare: calc(
				100vh - var(--topbar-h) - var(--safe-top) - var(--shell-inset-bottom) - 74px - 160px
			);
			position: sticky;
			inset-block-end: min(var(--shell-inset-bottom) + 10px, var(--spare) * 1000);
			z-index: var(--z-sticky);
			display: grid;
			padding: 8px;
			border-radius: var(--r-xl);
			background: var(--surface-raised);
			box-shadow: var(--elev-3), var(--inner-light);
		}
	}

	.photo {
		display: block;
		inline-size: 100%;
		block-size: auto;
		aspect-ratio: 16 / 7;
		object-fit: cover;
		border-radius: var(--r-lg);
		background: var(--surface-sunken);
	}
</style>
