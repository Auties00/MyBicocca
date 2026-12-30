<script lang="ts">
	import IconBarcode from '~icons/ph/barcode';
	import IconCheck from '~icons/ph/check-bold';
	import IconPlus from '~icons/ph/plus';
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import DishCourses from '#lib/features/mensa/components/DishCourses.svelte';
	import DishRow from '#lib/features/mensa/components/DishRow.svelte';
	import { CourseFolds } from '#lib/features/mensa/courseFolds.svelte.ts';
	import { menuCardArtUrl } from '#lib/features/mensa/artwork.ts';
	import { MENSA_PLACES } from '#lib/features/mensa/model.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import {
		PREVIEW_MENSA_COURSES,
		PREVIEW_MENSA_ORDER,
		PREVIEW_MENSA_SAVED,
		PREVIEW_TODAY,
		PREVIEW_WEEK_DAYS
	} from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();

	const place = MENSA_PLACES[0]; // Mensa U12
	/* From today to Friday: the canteen's week. */
	const days = PREVIEW_WEEK_DAYS.slice(PREVIEW_WEEK_DAYS.indexOf(PREVIEW_TODAY), 5);
	const dayName = (day: string) => {
		const ahead = PREVIEW_WEEK_DAYS.indexOf(day) - PREVIEW_WEEK_DAYS.indexOf(PREVIEW_TODAY);
		if (ahead === 0) return m.mensa_today();
		if (ahead === 1) return m.mensa_tomorrow();
		return new Intl.DateTimeFormat(getLocale(), { weekday: 'short', timeZone: 'UTC' }).format(
			new Date(day)
		);
	};
	const nothing = () => {};
	/* All open: the order in the bar is among their dishes. */
	const folds = new CourseFolds(() => true);
</script>

<!-- The canteen's menu signed in, as MensaPage.svelte lays it out in one column, with its own rows. -->
<PreviewAppShell {sizeClass} active="services" mobileTitle={m.mensa_title()} mobileBack>
	<div class="stage">
		<Page width="dashboard">
			<PageHeader
				title={m.mensa_title()}
				back={{ href: shellHref('services'), label: m.shell_services() }}
			/>

			<Tabs
				label={m.mensa_title()}
				value="menu"
				items={[
					{ value: 'menu', label: m.mensa_menu() },
					{ value: 'catalog', label: m.mensa_catalog_tab() },
					{ value: 'orders', label: m.mensa_orders() },
					{ value: 'preferences', label: m.mensa_preferences() }
				]}
				fill={sizeClass === 'compact'}
				dense={sizeClass === 'compact'}
			/>

			<div class="menu-column">
				<ListGroup label={m.mensa_choose_place()}>
					<ListRow
						title={place.label}
						description={m.mensa_lunch_and_dinner()}
						onclick={nothing}
						{leading}
						{trailing}
						{actions}
					/>
				</ListGroup>

				<div class="day-strip">
					{#each days as day (day)}
						<div class={['day', { active: day === PREVIEW_TODAY }]}>
							<span class="day-name">{dayName(day)}</span>
							<strong>{Number(day.slice(-2))}</strong>
						</div>
					{/each}
				</div>

				<DishCourses courses={PREVIEW_MENSA_COURSES} {folds}>
					{#snippet empty()}{/snippet}
					{#snippet row(dish, course)}
						{@const chosen = PREVIEW_MENSA_ORDER.includes(dish.id)}
						<DishRow {dish} courseId={course.id} allergenIds={[]} onopen={nothing}>
							{#snippet actions()}
								<span class={['icon-action', { chosen }]}>
									{#if chosen}<IconCheck />{:else}<IconPlus />{/if}
								</span>
								<span class="icon-action">
									{#if PREVIEW_MENSA_SAVED.includes(dish.id)}
										<IconStarFill style="color:var(--accent-text)" />
									{:else}
										<IconStar />
									{/if}
								</span>
							{/snippet}
						</DishRow>
					{/snippet}
				</DishCourses>
			</div>
		</Page>
		<div class="cart-bar">
			<strong>{m.mensa_cart_count({ count: PREVIEW_MENSA_ORDER.length })}</strong>
			<Button variant="solid" onclick={nothing}>{m.mensa_review_order()}</Button>
		</div>
	</div>
</PreviewAppShell>

{#snippet leading()}
	<img class="booklet" src={menuCardArtUrl(place, place.menuIds[0], '')} alt="" />
{/snippet}
{#snippet trailing()}<span class="change">{m.mensa_change()}</span>{/snippet}
{#snippet actions()}
	<IconButton icon={IconBarcode} label={m.mensa_barcode()} onclick={nothing} />
{/snippet}

<style>
	/* MensaPage.svelte's styles for what is not a part of its own. */
	.stage {
		position: relative;
		flex: 1;
		min-block-size: 0;
	}

	.menu-column {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.booklet {
		inline-size: 40px;
		block-size: 48px;
		object-fit: contain;
	}

	.change {
		color: var(--accent-text);
		font: var(--type-ui-strong);
	}

	.day-strip {
		display: flex;
		gap: var(--sp-2);
		min-inline-size: 0;
	}

	.day {
		display: grid;
		flex: 1 0 max(60px, 4rem);
		justify-items: center;
		gap: 2px;
		max-inline-size: 7rem;
		padding: 8px 4px;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.day.active {
		background: var(--container);
		color: var(--on-container);
	}

	.day-name {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.day-name::first-letter {
		text-transform: uppercase;
	}

	.day.active .day-name {
		color: inherit;
	}

	.day strong {
		font: var(--type-title-m);
		font-variant-numeric: tabular-nums;
	}

	.icon-action {
		display: inline-grid;
		place-items: center;
		min-inline-size: 38px;
		min-block-size: 38px;
		border-radius: var(--r-sm);
		color: var(--text-muted);
	}

	.icon-action.chosen {
		background: var(--container);
		color: var(--on-container);
	}

	/* At the foot of what is in sight, as it stands over the dishes of the page. */
	.cart-bar {
		position: absolute;
		inset-inline: var(--gutter);
		inset-block-end: var(--sp-3);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		padding: var(--sp-3) var(--sp-4);
		border: 1px solid var(--hairline-strong);
		border-radius: var(--r-xl);
		background: var(--surface-raised);
		box-shadow: var(--elev-3);
	}

	.cart-bar strong {
		font: var(--type-body-strong);
	}
</style>
