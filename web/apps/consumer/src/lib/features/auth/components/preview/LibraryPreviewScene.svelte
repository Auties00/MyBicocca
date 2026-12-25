<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCalendarCheck from '~icons/ph/calendar-check';
	import IconDotsThree from '~icons/ph/dots-three-outline-vertical';
	import IconUser from '~icons/ph/user-circle';
	import HomeCards from '#lib/features/library/components/HomeCards.svelte';
	import { accountHref, bookingsHref, servicesHref } from '#lib/features/library/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import { PREVIEW_LIBRARIES, PREVIEW_LIBRARY_NOW, PREVIEW_RESERVATIONS } from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();
</script>

<PreviewAppShell {sizeClass} active="services" mobileTitle={m.library_title()} mobileBack>
	<Page width="dashboard">
		<PageHeader
			title={m.library_title()}
			subtitle={m.library_subtitle_home()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
		>
			{#snippet actions()}
				{#if sizeClass === 'expanded'}
					<IconButton
						icon={IconArrowClockwise}
						label={m.common_refresh()}
						variant="outline"
						onclick={() => {}}
					/>
				{/if}
				<IconButton
					icon={IconUser}
					label={m.library_account()}
					variant="outline"
					href={accountHref()}
				/>
				<IconButton
					icon={IconDotsThree}
					label={m.library_account_menu()}
					variant="ghost"
					onclick={() => {}}
				/>
			{/snippet}
		</PageHeader>

		<div class="layout">
			<HomeCards
				names={PREVIEW_LIBRARIES.slice(0, 2).map((library) => library.name)}
				next={PREVIEW_RESERVATIONS[0]}
				now={PREVIEW_LIBRARY_NOW}
			/>
			<ListGroup label={m.library_title()}>
				<ListRow
					title={m.library_my_bookings()}
					description={m.library_bookings_scheduled_count({ count: PREVIEW_RESERVATIONS.length })}
					icon={IconCalendarCheck}
					href={bookingsHref()}
				/>
				<ListRow
					title={m.library_services()}
					description={m.library_services_subtitle()}
					icon={IconBookOpen}
					href={servicesHref()}
				/>
			</ListGroup>
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* Exact LibraryHome.svelte layout */
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: var(--sp-4);
	}

	@container page (width >= 1000px) {
		.layout {
			grid-template-columns: minmax(0, 3fr) minmax(300px, 2fr);
		}
	}
</style>
