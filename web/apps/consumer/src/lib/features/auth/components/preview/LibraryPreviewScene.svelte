<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconDotsThree from '~icons/ph/dots-three-outline-vertical';
	import LibraryCard from '#lib/features/library/components/LibraryCard.svelte';
	import { whenShort } from '#lib/features/library/format.ts';
	import { reservationHref } from '#lib/features/library/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import BookingCard from '#lib/ui/BookingCard.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import {
		PREVIEW_LIBRARIES,
		PREVIEW_LIBRARY_NOW,
		PREVIEW_RESERVATIONS,
		PREVIEW_STUDENT
	} from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();
</script>

<PreviewAppShell {sizeClass} active="services" mobileTitle={m.library_title()} mobileBack>
	<Page width="dashboard">
		<PageHeader
			title={m.library_title()}
			subtitle={m.library_booking_count({ count: PREVIEW_RESERVATIONS.length })}
			back={{ href: shellHref('services'), label: m.shell_services() }}
		/>

		<div class="layout">
			<section class="section">
				<SectionHeader
					title={m.library_bookings_heading()}
					description={m.library_linked_as({ email: PREVIEW_STUDENT.email })}
				>
					{#snippet actions()}
						{#if sizeClass === 'expanded'}
							<IconButton
								icon={IconArrowClockwise}
								label={m.common_refresh()}
								variant="outline"
								size="sm"
								onclick={() => {}}
							/>
						{/if}
						<IconButton
							icon={IconDotsThree}
							label={m.library_account_menu()}
							variant="ghost"
							size="sm"
							onclick={() => {}}
						/>
					{/snippet}
				</SectionHeader>

				<ul class="bookings">
					{#each PREVIEW_RESERVATIONS as reservation (reservation.id)}
						{@const ongoing = reservation.state === 'ongoing'}
						<li>
							<BookingCard
								href={reservationHref(reservation.id)}
								date={reservation.start}
								title={reservation.library}
								status={ongoing ? { label: m.library_ongoing(), tone: 'accent' } : undefined}
								when={whenShort(reservation, PREVIEW_LIBRARY_NOW)}
								place={reservation.place ? { label: reservation.place } : undefined}
							>
								{#snippet subtitle()}
									<span translate="no">{reservation.seatShort}</span>
									{#if reservation.outlet}· {m.library_power_outlet()}{/if}
								{/snippet}
							</BookingCard>
						</li>
					{/each}
				</ul>
			</section>

			<section class="section">
				<SectionHeader title={m.library_libraries_heading()} />
				<ul class="libraries">
					{#each PREVIEW_LIBRARIES as library (library.id)}
						<li><LibraryCard {library} eager preview /></li>
					{/each}
				</ul>
			</section>
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* Exact LibraryHome.svelte layout */
	.layout {
		display: grid;
		align-items: start;
		gap: var(--page-gap);
	}

	@container page (width >= 1000px) {
		.layout {
			grid-template-columns: minmax(300px, 1fr) minmax(0, 2fr);
			column-gap: var(--sp-8);
		}
	}

	.section {
		display: grid;
		align-content: start;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.bookings,
	.libraries {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.bookings {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
	}

	.libraries {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
		gap: var(--sp-4);
	}

	@container page (width >= 1000px) {
		.bookings {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
