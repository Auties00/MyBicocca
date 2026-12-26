<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import { untrack } from 'svelte';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import { preferredCampus, sortForCampus } from '../catalog.ts';
	import { homeHref } from '../links.ts';
	import { refreshWhileVisible } from '../live.svelte.ts';
	import { bookableLibraries } from '../model.ts';
	import { librariesQuery } from '../queries.ts';
	import LibraryList from './LibraryList.svelte';

	const libraries = query(() => session.current && librariesQuery(session.current));
	refreshWhileVisible(() => libraries.refresh());

	/* Read once: the libraries never change places under the student. */
	const campus = untrack(() => session.current && preferredCampus(session.current.account));
	const list = $derived(
		libraries.data ? sortForCampus(bookableLibraries(libraries.data), campus) : undefined
	);

	/* Spins for a refresh the student asked for, not for the occupancy's own every minute. */
	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		try {
			await libraries.refresh();
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:head>
	<title>{m.library_libraries_heading()} · {m.library_title()} · {m.app_name()}</title>
</svelte:head>

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={m.library_libraries_heading()}
			subtitle={campus ? m.library_subtitle_your_campus() : m.library_subtitle_choose_site()}
			back={{ href: homeHref(), label: m.library_title() }}
		>
			{#snippet actions()}
				{#if expanded.current}
					<IconButton
						icon={IconArrowClockwise}
						label={m.common_refresh()}
						variant="outline"
						loading={refreshing}
						onclick={refresh}
					/>
				{/if}
			{/snippet}
		</PageHeader>

		<LibraryList {libraries} {list} onrefresh={refresh} {refreshing} />
	</Page>
</PullToRefresh>
