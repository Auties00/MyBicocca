<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { snapshot } from '$app/navigation';
	import { page } from '$app/state';
	import IconArrowsInLineVertical from '~icons/ph/arrows-in-line-vertical';
	import IconArrowsOutLineVertical from '~icons/ph/arrows-out-line-vertical';
	import IconBooks from '~icons/ph/books';
	import IconChatCircleText from '~icons/ph/chat-circle-text';
	import IconFileText from '~icons/ph/file-text-duotone';
	import IconFilePdf from '~icons/ph/file-pdf';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { rememberTabState } from '#lib/shell/tabMemory.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { reducedMotion } from '#lib/ui/media.ts';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { ExternalHref, Icon } from '#lib/ui/types.ts';
	import { getCourse } from '../../course.svelte.ts';
	import { buildSyllabus, courseMetadata, pickSyllabus, type Syllabus } from '../../syllabus.ts';
	import Fold from '../Fold.svelte';
	import TeacherHtml from '../TeacherHtml.svelte';
	import InfoPanel from './InfoPanel.svelte';
	import Programme from './Programme.svelte';
	import StaffList from './StaffList.svelte';

	const course = getCourse();
	const info = $derived(course.info);
	const record = $derived(course.record);

	const tab = $derived(info.data && pickSyllabus(info.data.syllabus, course.language));
	const syllabus = $derived(buildSyllabus(tab?.fields ?? [], courseMetadata(course.course)));

	const sections = $derived(
		[
			{ id: 'objectives', title: m.course_objectives(), html: syllabus.objectives },
			{ id: 'summary', title: m.course_summary(), html: syllabus.summary },
			{ id: 'programme', title: m.course_programme(), html: null },
			{ id: 'prerequisites', title: m.course_prerequisites(), html: syllabus.prerequisites },
			{ id: 'teaching', title: m.course_teaching_method(), html: syllabus.teachingMethod },
			{ id: 'material', title: m.course_reference_material(), html: syllabus.referenceMaterial },
			{ id: 'assessment', title: m.course_assessment(), html: syllabus.assessment },
			{ id: 'office-hours', title: m.course_office_hours(), html: syllabus.officeHours },
			{ id: 'goals', title: m.course_sustainable_goals(), html: syllabus.sustainableGoals }
		].filter(
			(section) =>
				section.html !== null ||
				(section.id === 'programme' &&
					(syllabus.programme.length > 0 || syllabus.programmeHtml !== null))
		)
	);

	const hasFacts = $derived(
		syllabus.credits !== null ||
			syllabus.hours !== null ||
			syllabus.language !== null ||
			syllabus.semester !== null
	);

	/* Most of the facts are the record's, which may come after the course page: their place is kept. */
	const factsPending = $derived(record.data === undefined && record.status === 'pending');
	/* The rows of most courses, for their room alone. */
	const usualFacts: Syllabus = $derived({
		...syllabus,
		credits: syllabus.credits ?? 8,
		hours: syllabus.hours ?? 64,
		language: syllabus.language ?? 'Italiano',
		semester: syllabus.semester ?? 'first'
	});

	interface CourseLink {
		id: string;
		title: string;
		icon: Icon;
		href: string | null | undefined;
	}

	const links = $derived(
		(
			[
				{
					id: 'pdf',
					title: m.course_link_syllabus_pdf(),
					icon: IconFilePdf,
					href: tab?.exportPdfUrl
				},
				{
					id: 'opinions',
					title: m.course_link_opinions(),
					icon: IconChatCircleText,
					href: info.data?.studentOpinionUrl
				},
				{
					id: 'library',
					title: m.course_link_library(),
					icon: IconBooks,
					href: info.data?.bibliographyUrl
				}
			] satisfies CourseLink[]
		).flatMap(({ href, ...link }) =>
			href && /^https?:\/\//.test(href) ? [{ ...link, href: href as ExternalHref }] : []
		)
	);

	/*
	 * Beside the short answers there is room for the syllabus as one text; without that room its
	 * sections open one by one, the first one open. Measured here: Safari 15 and Chrome 91 know no
	 * container queries.
	 */
	let width = $state(0);
	const wide = $derived(width >= 860);
	let sideHeight = $state(0);

	const choices = new SvelteMap<string, boolean>();
	const isOpen = (id: string) => choices.get(id) ?? sections[0]?.id === id;
	const allOpen = $derived(sections.every(({ id }) => isOpen(id)));
	function toggleAll() {
		const open = !allOpen;
		for (const { id } of sections) choices.set(id, open);
	}

	let revealed = '';
	const capture = () => [...choices];
	const restore = (state: [string, boolean][]) => {
		choices.clear();
		for (const [id, open] of state) choices.set(id, open);
		// Back on the page, its own place counts, not the section its address once named.
		revealed = page.url.hash;
	};
	snapshot({ capture, restore });
	rememberTabState('course-overview', capture, restore);

	/* A link to a section opens it and goes there. */
	$effect(() => {
		const hash = page.url.hash;
		if (width === 0 || sections.length === 0 || hash === revealed) return;
		revealed = hash;
		const section = sections.find(({ id }) => hash === `#overview-${id}`);
		if (section) void reveal(section.id);
	});

	async function reveal(id: string) {
		choices.set(id, true);
		await tick();
		const target = document.getElementById(`overview-${id}`);
		target?.scrollIntoView({ behavior: reducedMotion.current ? 'instant' : 'smooth' });
		target?.querySelector<HTMLElement>('.toggle')?.focus({ preventScroll: true });
	}

	const loading = $derived(info.data === undefined && info.status === 'pending');
	const gate = new LoadingGate(() => loading);
	const empty = $derived(
		info.data !== undefined &&
			record.status !== 'pending' &&
			!hasFacts &&
			sections.length === 0 &&
			course.staff.length === 0
	);
	const failed = $derived(info.status === 'error' && info.error !== undefined);
	const stale = $derived(info.error !== undefined && info.data !== undefined);
</script>

<svelte:head>
	<title>{course.title ?? m.course_loading()} · {m.app_name()}</title>
</svelte:head>

<!-- The facts as they will be, bars over their words: as tall at any text size. -->
{#snippet factsComing()}
	<div class="facts coming" aria-hidden="true"><InfoPanel syllabus={usualFacts} /></div>
{/snippet}

{#snippet body(id: string, html: string | null)}
	{#if id === 'programme' && syllabus.programme.length > 0}
		<Programme parts={syllabus.programme} />
	{:else if id === 'programme' && syllabus.programmeHtml}
		<TeacherHtml html={syllabus.programmeHtml} />
	{:else if html}
		<TeacherHtml {html} />
	{/if}
{/snippet}

{#snippet side()}
	<div class="side" bind:clientHeight={sideHeight} style:--side-h="{sideHeight}px">
		{#if factsPending}
			{@render factsComing()}
		{:else if hasFacts}
			<section aria-labelledby="overview-info">
				<h2 class="sr-only" id="overview-info">{m.course_info_title()}</h2>
				<InfoPanel {syllabus} />
			</section>
		{/if}
		{#if course.staff.length > 0}
			<div id="overview-staff"><StaffList staff={course.staff} courseTitle={course.title} /></div>
		{/if}
		{#if links.length > 0}
			<ListGroup title={m.course_links_label()} size="sm" columns>
				{#each links as link (link.id)}
					<ListRow title={link.title} icon={link.icon} href={link.href} />
				{/each}
			</ListGroup>
		{/if}
	</div>
{/snippet}

{#snippet main()}
	<div class="main">
		{#if failed && info.error}
			<ErrorState
				title={m.course_syllabus_failed()}
				message={errorMessage(info.error)}
				onretry={info.refresh}
				retrying={info.refreshing}
			/>
		{:else if sections.length === 0}
			{#if info.data !== undefined}
				<EmptyState
					icon={IconFileText}
					title={m.course_overview_empty_title()}
					body={m.course_overview_empty_body()}
				/>
			{/if}
		{:else if wide}
			<h2 class="sr-only">{m.course_syllabus()}</h2>
			{#each sections as { id, title, html } (id)}
				<section class="section" id="overview-{id}" aria-labelledby="overview-{id}-title">
					<h3 class="heading" id="overview-{id}-title">{title}</h3>
					<div class="text">{@render body(id, html)}</div>
				</section>
			{/each}
		{:else}
			<SectionHeader
				title={m.course_syllabus()}
				actions={sections.length > 1 ? foldActions : undefined}
			/>
			<ol class="folds">
				{#each sections as { id, title, html } (id)}
					<li>
						<Fold
							id="overview-{id}"
							{title}
							bind:open={() => isOpen(id), (open) => choices.set(id, open)}
						>
							<div class="folded">{@render body(id, html)}</div>
						</Fold>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{/snippet}

{#snippet foldActions()}
	<Button
		variant="ghost"
		size="sm"
		icon={allOpen ? IconArrowsInLineVertical : IconArrowsOutLineVertical}
		onclick={toggleAll}
	>
		{allOpen ? m.course_collapse_all() : m.course_expand_all()}
	</Button>
{/snippet}

{#if stale && info.error}
	<div class="notice">
		<ErrorState
			variant="stale"
			message={errorMessage(info.error)}
			updatedAt={info.updatedAt ? new Date(info.updatedAt) : undefined}
			onretry={info.refresh}
			retrying={info.refreshing}
		/>
	</div>
{/if}

{#if failed && record.status === 'error' && info.error}
	<ErrorState
		title={m.course_overview_failed()}
		message={errorMessage(info.error)}
		onretry={() => {
			void info.refresh();
			void record.refresh();
		}}
		retrying={info.refreshing || record.refreshing}
	/>
{:else if empty}
	<EmptyState
		size="cover"
		icon={IconFileText}
		title={m.course_overview_empty_title()}
		body={m.course_overview_empty_body()}
	/>
{:else}
	<div class={['overview', { wide }]} bind:clientWidth={width}>
		{#if loading}
			<!-- Until the course page arrives the overview is one placeholder: what the record already knows
			     would otherwise show first and be pushed down when the rest comes. -->
			<div class="placeholder" role="status" aria-busy="true" aria-label={m.course_loading()}>
				{#if gate.visible}
					<div class="side">{@render factsComing()}</div>
					<div class="main">
						{#each [5, 3, 6] as lines, index (index)}
							<div class="section">
								<Skeleton width="30%" height="1.4em" />
								<Skeleton variant="text" {lines} />
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{:else if wide}
			{@render main()}
			{@render side()}
		{:else}
			{@render side()}
			{@render main()}
		{/if}
	</div>
{/if}

<style>
	.notice {
		margin-block-end: var(--sp-5);
	}

	/* A storage that may only be slow (ErrorState): nothing to say yet. */
	.notice:empty {
		display: none;
	}

	.overview,
	.placeholder {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--page-gap);
	}

	.wide,
	.wide .placeholder {
		grid-template-columns: minmax(0, 1fr) clamp(300px, 36%, 360px);
		align-items: start;
	}

	.wide .placeholder {
		grid-column: 1 / -1;
	}

	.side,
	.main {
		display: grid;
		align-content: start;
		gap: var(--sp-3);
		min-inline-size: 0;
	}

	.wide .main {
		grid-area: 1 / 1;
		gap: var(--sp-7);
	}

	/*
	 * In sight beside the text; a column taller than the window shows its end before it stays. By the window
	 * as it is measured: `100vh` counts the room of a tablet browser's bar too, and while that is out the
	 * column's last link stood under the edge.
	 */
	.wide .side {
		position: sticky;
		inset-block-start: min(
			var(--shell-inset-top) + var(--control-h-lg) + 24px,
			var(--fixed-height, 100vh) - var(--side-h, 0px) - 16px
		);
		grid-area: 1 / 2;
	}

	.section {
		display: grid;
		gap: 14px;
		min-inline-size: 0;
	}

	.heading {
		padding-block-end: 10px;
		border-block-end: 1px solid var(--hairline);
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	/* The headings' lines go up to the side column; text keeps a width to read. */
	.text {
		max-inline-size: 38rem;
		min-inline-size: 0;
	}

	.folds {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.folded {
		padding: 2px 16px 18px;
	}

	.coming :global(:is(dt, dd)) {
		position: relative;
		justify-self: start;
		visibility: hidden;
	}

	/* A bar in place of each of its words, as wide as they are. */
	.coming :global(:is(dt, dd))::after {
		content: '';
		position: absolute;
		inset: 14% 0;
		border-radius: var(--r-2xs);
		background: var(--track);
		visibility: visible;
	}
</style>
