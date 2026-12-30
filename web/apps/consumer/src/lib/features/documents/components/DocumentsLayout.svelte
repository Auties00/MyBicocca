<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import type { Snippet } from 'svelte';
	import type { ResolvedPathname } from '$app/types';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import type { Query } from '#lib/data/query.svelte.ts';
	import ReloadButton from '#lib/features/services/components/ReloadButton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import { provideDocumentsView } from '../view.ts';

	interface Props {
		title: string;
		/** The count once loaded, or a line that needs no data. */
		subtitle?: string;
		/** The list's query: its loading and failures are the page's. */
		query: Query<unknown>;
		/** Loaded with nothing to list. */
		empty: boolean;
		/** Heading of the error that replaces the page when nothing could load. */
		failedTitle: string;
		/** The open item's link; none when the list is all there is. */
		selected?: ResolvedPathname;
		/** The newest item's link: what stands beside the list until one is picked. */
		newest?: ResolvedPathname;
		/** Every item's link in list order, for J and K. */
		hrefs: readonly ResolvedPathname[];
		/** The page without an open item. */
		home: ResolvedPathname;
		/** The narrowest the detail may be beside the list; below, one replaces the other. */
		detailMin?: number;
		listLabel: string;
		detailLabel: string;
		/** A line under the subtitle, above both panes. */
		note?: Snippet;
		/** The line holds the page's filters: on phones it stays pinned under the top bar. */
		pinNote?: boolean;
		/** Above both panes, under the header: what the page needs said first. */
		banner?: Snippet;
		/** The list, told the open item while it shows beside it. */
		list: Snippet<[string | undefined]>;
		skeleton: Snippet;
		emptyState: Snippet;
		/** The open item, or what fills the second pane while none is. */
		children: Snippet;
	}

	let {
		title,
		subtitle,
		query,
		empty,
		failedTitle,
		selected,
		newest,
		hrefs,
		home,
		detailMin = 480,
		listLabel,
		detailLabel,
		note,
		pinNote = false,
		banner,
		list: rows,
		skeleton,
		emptyState,
		children
	}: Props = $props();

	let twoPanes = $state<boolean>();
	provideDocumentsView({
		get wide() {
			return twoPanes === true;
		}
	});

	const loaded = $derived(query.data !== undefined);
	const failed = $derived(query.status === 'error' && query.error !== undefined && !loaded);
	/* On one pane an open item is a page of its own, with its own header. */
	const alone = $derived(twoPanes !== true && selected !== undefined && !failed && !empty);
	/*
	 * Beside the list the newest one is open before any is picked, at the page's own address. J and K go
	 * on from it, but only once the page has opened: until then the focus belongs to the page's title.
	 */
	const beside = $derived(twoPanes ? (selected ?? newest) : undefined);
	let arrived = $state(false);
	afterNavigate(() => {
		arrived = true;
	});
	const gate = new LoadingGate(() => query.status === 'pending');
	const updatedAt = $derived(query.updatedAt ? new Date(query.updatedAt) : undefined);
</script>

{#snippet reload()}
	<ReloadButton onrefresh={query.refresh} refreshing={query.refreshing} disabled={!loaded} />
{/snippet}

<PullToRefresh onrefresh={query.refresh} refreshing={query.refreshing}>
	<Page width="dashboard" focusOnQuery>
		{#if !alone}
			<PageHeader
				{title}
				{subtitle}
				back={{ href: shellHref('services'), label: m.shell_services() }}
				loading={!loaded && query.status === 'pending' && { eyebrow: false, title: 1 }}
				actions={reload}
				iconActions
				meta={note}
				pinMeta={pinNote}
			/>
			{@render banner?.()}
			{#if query.error && loaded}
				<ErrorState
					variant="stale"
					message={errorMessage(query.error)}
					{updatedAt}
					onretry={query.refresh}
					retrying={query.refreshing}
				/>
			{/if}
		{/if}

		{#if failed && query.error}
			<ErrorState
				title={failedTitle}
				message={errorMessage(query.error)}
				onretry={query.refresh}
				retrying={query.refreshing}
			/>
		{:else if empty}
			{@render emptyState()}
		{:else}
			<ListDetail
				listWidth={280}
				{detailMin}
				bind:twoPanes
				{listLabel}
				{detailLabel}
				detail={selected === undefined ? undefined : item}
				placeholder={selected === undefined ? item : undefined}
				current={selected ?? (arrived ? beside : undefined)}
				items={hrefs}
				closeHref={home}
			>
				{#snippet list()}
					<div class="list">
						{#if !loaded}
							<div aria-busy="true">
								{#if gate.visible}{@render skeleton()}{/if}
							</div>
						{:else}
							{@render rows(beside)}
						{/if}
					</div>
				{/snippet}
			</ListDetail>
		{/if}
	</Page>
</PullToRefresh>

{#snippet item()}
	<div class="item">{@render children()}</div>
{/snippet}

<style>
	.list,
	.item {
		container: documents / inline-size;
	}

	.item {
		display: grid;
		gap: var(--page-gap);
	}
</style>
