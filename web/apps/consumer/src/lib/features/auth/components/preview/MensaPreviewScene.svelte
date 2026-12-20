<script lang="ts">
	import IconBasket from '~icons/ph/basket';
	import IconPlus from '~icons/ph/plus';
	import IconStar from '~icons/ph/star';
	import IconX from '~icons/ph/x';
	import AllergenIcons from '#lib/features/mensa/components/AllergenIcons.svelte';
	import { dishIllustrationUrl, menuCardArtUrl } from '#lib/features/mensa/artwork.ts';
	import { MENSA_PLACES } from '#lib/features/mensa/model.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import { PREVIEW_MENSA_COURSES, PREVIEW_STUDENT } from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();

	const activePlace = MENSA_PLACES[0]; // Mensa U12
	const shownPlaces = $derived(
		sizeClass === 'compact' ? MENSA_PLACES.slice(0, 2) : MENSA_PLACES.slice(0, 3)
	);
	const featuredDish = PREVIEW_MENSA_COURSES[0].dishes[0];
	const totalDishes = PREVIEW_MENSA_COURSES.reduce((sum, c) => sum + c.dishes.length, 0);
	const cartDishes = PREVIEW_MENSA_COURSES.flatMap((c) => c.dishes.filter((d) => d.inCart));

	const localeTag = $derived(getLocale() === 'it' ? 'it-IT' : 'en-GB');
	const formattedToday = $derived(
		new Intl.DateTimeFormat(localeTag, {
			weekday: 'long',
			day: 'numeric',
			month: 'long'
		}).format(new Date(2026, 9, 28))
	);
	const formattedTotal = $derived(
		new Intl.NumberFormat(localeTag, { style: 'currency', currency: 'EUR' }).format(4.8)
	);
</script>

<PreviewAppShell {sizeClass} active="services" mobileTitle={m.mensa_title()} mobileBack>
	<Page width="dashboard">
		<PageHeader
			title={m.mensa_title()}
			subtitle={m.mensa_subtitle()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
		>
			{#snippet actions()}
				{#if sizeClass !== 'compact'}
					<Button variant="solid" icon={IconBasket} onclick={() => {}}>
						{m.mensa_review_order()} · {cartDishes.length}
					</Button>
				{/if}
			{/snippet}
		</PageHeader>

		<div class="tabs" aria-hidden="true">
			<span class="tab active">{m.mensa_menu()}</span>
			<span class="tab">{m.mensa_catalog_tab()}</span>
			<span class="tab">{m.mensa_orders()}</span>
			<span class="tab">{m.mensa_preferences()}</span>
		</div>

		<div class={['workspace', { single: sizeClass !== 'expanded' }]}>
			<section class="menu-column">
				<div class="place-picker">
					{#each shownPlaces as place (place.id)}
						<div class={['place-btn', { active: place.id === activePlace.id }]}>
							<span class="place-icon">
								<img class="place-cover" src={menuCardArtUrl(place, place.menuIds[0], '')} alt="" />
							</span>
							<span class="place-text">
								<strong>{place.label}</strong>
								<small>
									{place.lunchOnly ? m.mensa_lunch_only() : m.mensa_lunch_and_dinner()}
								</small>
							</span>
						</div>
					{/each}
				</div>

				{#if sizeClass !== 'compact'}
					<section class="menu-intro">
						<div class="intro-copy">
							<div class="intro-kicker-row">
								<img class="intro-booklet" src={menuCardArtUrl(activePlace, 400, '')} alt="" />
								<div>
									<p class="eyebrow">{activePlace.label}</p>
									<h2>{m.mensa_menu()}</h2>
								</div>
							</div>
							<p class="intro-date">{formattedToday} · {m.mensa_lunch_only().split(' ')[0]}</p>
							<div class="menu-stats">
								<span>{m.mensa_course_count({ count: PREVIEW_MENSA_COURSES.length })}</span>
								<span>{m.mensa_dish_count({ count: totalDishes })}</span>
							</div>
						</div>
						<div class="intro-photo">
							<img
								class="dish-illustration hero-illustration"
								src={dishIllustrationUrl(featuredDish.id, featuredDish.name, featuredDish.courseId)}
								alt=""
							/>
							<div class="photo-label">
								<span>{m.mensa_today_on_menu()}</span>
								<strong>{featuredDish.name}</strong>
							</div>
						</div>
					</section>
				{/if}

				<article class="paper">
					<nav class="course-filter" aria-hidden="true">
						<span class="pill active">
							{m.mensa_all_courses()} <small>{totalDishes}</small>
						</span>
						{#each PREVIEW_MENSA_COURSES as course (course.id)}
							<span class="pill">{course.name} <small>{course.dishes.length}</small></span>
						{/each}
					</nav>

					<div class={['course-grid', { 'multi-col': sizeClass !== 'compact' }]}>
						{#each PREVIEW_MENSA_COURSES.slice(0, sizeClass === 'compact' ? 2 : 3) as course (course.id)}
							<section class="course">
								<header class="course-heading">
									<h3>{course.name}</h3>
									<span>{course.dishes.length}</span>
								</header>
								<ul>
									{#each course.dishes.slice(0, sizeClass === 'compact' ? 2 : 3) as dish (dish.id)}
										<li class:selected={dish.inCart}>
											<span class="dish-photo">
												<img
													class="dish-illustration"
													src={dishIllustrationUrl(dish.id, dish.name, dish.courseId)}
													alt=""
												/>
											</span>
											<div class="dish-name">
												<strong>{dish.name}</strong>
												<small class="dish-kcal">
													<span
														class="kcal-dot"
														style:background={dish.kcalColor}
														aria-hidden="true"
													></span>
													{dish.kcal} · {dish.tags.join(' · ')}
												</small>
												{#if dish.allergens.length}
													<span class="allergen-list">
														<AllergenIcons items={dish.allergens} compact />
													</span>
												{/if}
											</div>
											<div class="dish-actions">
												<span class="icon-action">
													{#if dish.inCart}<IconX />{:else}<IconPlus />{/if}
												</span>
												{#if sizeClass !== 'compact'}
													<span class="icon-action">
														<IconStar
															style={dish.starred
																? 'color:var(--accent-text);fill:currentColor'
																: undefined}
														/>
													</span>
												{/if}
											</div>
										</li>
									{/each}
								</ul>
							</section>
						{/each}
					</div>
				</article>
			</section>

			{#if sizeClass === 'expanded'}
				<aside class="side-column">
					<section class="panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">{m.mensa_account()}</p>
								<h3 translate="no">{PREVIEW_STUDENT.name}</h3>
							</div>
						</div>
						<p class="muted">{PREVIEW_STUDENT.email}</p>
					</section>

					<section class="panel cart-panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">{activePlace.label}</p>
								<h3>{m.mensa_review_order()}</h3>
							</div>
							<span class="total-chip">{formattedTotal}</span>
						</div>
						<div class="cart-list">
							{#each cartDishes as dish (dish.id)}
								<div class="cart-row">
									<span>{dish.name}</span>
									<IconX aria-hidden="true" />
								</div>
							{/each}
						</div>
						<Button variant="solid" full icon={IconBasket} onclick={() => {}}>
							{m.mensa_review_order()} · {cartDishes.length}
						</Button>
					</section>
				</aside>
			{/if}
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* Exact MensaPage.svelte menu workspace styles */
	.tabs {
		display: flex;
		gap: var(--sp-1);
		border-bottom: 1px solid var(--hairline);
		overflow: hidden;
	}

	.tab {
		padding: var(--sp-2) var(--sp-4);
		color: var(--text-muted);
		font: var(--type-label);
		white-space: nowrap;
	}

	.tab.active {
		color: var(--accent-text);
		box-shadow: inset 0 -2px var(--accent);
	}

	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(240px, 0.72fr);
		align-items: start;
		gap: var(--sp-5);
	}

	.workspace.single {
		grid-template-columns: minmax(0, 1fr);
	}

	.menu-column,
	.side-column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.place-picker {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
		gap: var(--sp-2);
		/* Level between the tab row above and the menu below. */
		translate: 0 -0.475rem;
	}

	.place-btn {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		min-inline-size: 0;
		padding: var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: var(--surface-raised);
		color: var(--text);
	}

	.place-btn.active {
		border-color: var(--accent);
		background: var(--container);
		color: var(--accent-text);
	}

	.place-icon {
		display: grid;
		flex: 0 0 32px;
		inline-size: 32px;
		block-size: 46px;
		place-items: center;
	}

	.place-cover {
		inline-size: 100%;
		block-size: 100%;
		object-fit: contain;
	}

	.place-text {
		display: grid;
		min-inline-size: 0;
		gap: 2px;
	}

	.place-text strong {
		overflow: hidden;
		font: var(--type-label);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.place-text small {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.menu-intro {
		position: relative;
		min-block-size: 174px;
		overflow: hidden;
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background:
			radial-gradient(
				ellipse at 15% 115%,
				color-mix(in oklch, var(--accent) 18%, transparent),
				transparent 55%
			),
			linear-gradient(125deg, var(--surface-raised), var(--container));
		box-shadow: var(--elev-1);
	}

	.intro-copy {
		display: grid;
		align-content: center;
		inline-size: calc(100% - 210px);
		min-block-size: 174px;
		padding: var(--sp-5);
		gap: 4px;
	}

	.intro-kicker-row {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	.intro-booklet {
		inline-size: 38px;
		block-size: 58px;
		flex: 0 0 38px;
		object-fit: contain;
	}

	.eyebrow {
		margin: 0;
		color: var(--accent-text);
		font: var(--type-meta);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.intro-copy h2 {
		margin: 2px 0 0;
		font: var(--type-title-l);
		font-family: var(--font-display);
	}

	.intro-date {
		margin: 4px 0 0;
		color: var(--text-muted);
		font: var(--type-label);
		text-transform: capitalize;
	}

	.menu-stats {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		margin-block-start: var(--sp-2);
	}

	.menu-stats span {
		padding: var(--sp-1) var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: var(--surface-raised);
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.intro-photo {
		position: absolute;
		inset-block: var(--sp-3);
		inset-inline-end: var(--sp-3);
		inline-size: 196px;
		overflow: hidden;
		border-radius: calc(var(--r-lg) - var(--sp-1));
		background: var(--surface-sunken);
	}

	.dish-illustration {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: contain;
		padding: 4px;
		background: var(--container);
	}

	.hero-illustration {
		padding: var(--sp-3);
	}

	.photo-label {
		position: absolute;
		inset-inline: var(--sp-2);
		inset-block-end: var(--sp-2);
		display: grid;
		gap: 1px;
		padding: var(--sp-2) var(--sp-3);
		border: 1px solid color-mix(in srgb, white 25%, transparent);
		border-radius: var(--r-md);
		background: color-mix(in srgb, black 64%, transparent);
		color: white;
		backdrop-filter: blur(10px);
	}

	.photo-label span {
		font: var(--type-meta);
		font-size: 0.72rem;
		opacity: 0.82;
	}

	.photo-label strong {
		font: var(--type-label);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.paper {
		min-inline-size: 0;
		padding: var(--sp-4);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background:
			repeating-linear-gradient(
				0deg,
				transparent 0 37px,
				color-mix(in srgb, var(--hairline) 45%, transparent) 38px
			),
			var(--surface-raised);
		box-shadow: var(--elev-1);
	}

	.course-filter {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		margin-block-end: var(--sp-3);
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.pill.active {
		border-color: var(--accent);
		background: var(--container);
		color: var(--accent-text);
	}

	.pill small {
		opacity: 0.75;
		font-variant-numeric: tabular-nums;
	}

	.course-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		align-items: start;
	}

	.course-grid.multi-col {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.course {
		min-inline-size: 0;
		padding: var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: color-mix(in srgb, var(--surface-raised) 92%, var(--container));
	}

	.course-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		margin-block-end: var(--sp-2);
		padding-block-end: var(--sp-2);
		border-block-end: 1px dashed var(--hairline);
	}

	.course h3 {
		margin: 0;
		color: var(--accent-text);
		font: var(--type-label);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.course-heading > span {
		display: grid;
		place-items: center;
		min-inline-size: 24px;
		min-block-size: 24px;
		padding-inline: 6px;
		border-radius: 50%;
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-meta);
	}

	.course ul {
		display: grid;
		gap: var(--sp-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.course li {
		display: grid;
		grid-template-columns: 48px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--sp-2);
		padding: 6px;
		border-radius: var(--r-sm);
	}

	.course li.selected {
		background: var(--container);
	}

	.dish-photo {
		display: grid;
		place-items: center;
		inline-size: 48px;
		block-size: 48px;
		overflow: hidden;
		border-radius: var(--r-sm);
	}

	.dish-name {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.dish-name strong {
		font: var(--type-ui-strong);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dish-kcal {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--text-muted);
		font: var(--type-meta);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.kcal-dot {
		inline-size: 7px;
		block-size: 7px;
		border-radius: 50%;
		flex: 0 0 7px;
	}

	.allergen-list {
		margin-block-start: 2px;
	}

	.dish-actions {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.icon-action {
		display: inline-grid;
		place-items: center;
		inline-size: 30px;
		block-size: 30px;
		color: var(--text-muted);
	}

	.panel {
		display: grid;
		gap: var(--sp-3);
		padding: var(--sp-4);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		box-shadow: var(--elev-1);
	}

	.panel-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--sp-2);
	}

	.panel h3 {
		margin: 2px 0 0;
		font: var(--type-title-s);
	}

	.muted {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.total-chip {
		padding: 4px 10px;
		border-radius: var(--r-pill);
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
	}

	.cart-list {
		display: grid;
		gap: 6px;
	}

	.cart-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: 8px 10px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		font: var(--type-meta);
		color: var(--text);
	}

	.cart-row :global(svg) {
		flex-shrink: 0;
		color: var(--text-muted);
	}
</style>
