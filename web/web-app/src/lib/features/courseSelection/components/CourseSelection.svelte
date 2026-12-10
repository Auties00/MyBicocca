<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconBooks from '~icons/ph/books-duotone';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconDeselect from '~icons/material-symbols/deselect';
	import IconSelectAll from '~icons/material-symbols/select-all';
	import IconPlus from '~icons/ph/plus';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/ui/Badge.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import type { CourseSelectionController } from '../controller.svelte.ts';
	import {
		courseLine,
		courseName,
		statusLabel,
		yearGroupSummary,
		yearGroupTitle
	} from '../labels.ts';
	import type { CourseYearGroup } from '../plan.ts';
	import type { CatalogCourse } from '../queries.ts';
	import AddCourse from './AddCourse.svelte';
	import SplitPicker from './SplitPicker.svelte';

	interface Props {
		controller: CourseSelectionController;
		/** Loads the courses again after a failure. */
		onretry: () => void;
		/** The level of the year headings, under the page's or the sheet's own title. */
		level?: 2 | 3;
		/** One year at a time, under tabs, rather than every year on one long list. */
		paged?: boolean;
		/** The year on screen when paged, by its `courseYear`: the first one while none is chosen. */
		year?: string;
		onyear?: (year: string) => void;
	}

	let { controller, onretry, level = 2, paged = false, year, onyear }: Props = $props();

	const yearTabs = $derived(
		controller.groups.map((group) => ({
			value: String(group.courseYear),
			label: yearGroupTitle(group)
		}))
	);
	const openGroup = $derived(
		controller.groups.find((group) => String(group.courseYear) === year) ?? controller.groups[0]
	);

	/** Every course of a year is checked: the select-all button then clears them instead. */
	function allChecked(group: CourseYearGroup<CatalogCourse>): boolean {
		return (
			group.courses.length > 0 && group.courses.every((course) => controller.isChecked(course.code))
		);
	}

	function setAll(group: CourseYearGroup<CatalogCourse>, checked: boolean) {
		for (const course of group.courses) controller.toggle(course.code, checked);
	}

	/** The course whose split is being chosen, by `adCod`: its options can narrow while it is open. */
	let pickingCode = $state<string>();
	const picking = $derived(controller.courses.find((course) => course.code === pickingCode));
	let pickerOpen = $state(false);

	/** The year a course of another programme is being added to. */
	let addingTo = $state.raw<CourseYearGroup>();
	let addOpen = $state(false);

	function pick(course: CatalogCourse) {
		void controller.narrow(course);
		pickingCode = course.code;
		pickerOpen = true;
	}

	function addTo(group: CourseYearGroup) {
		addingTo = group;
		addOpen = true;
	}
</script>

{#if controller.ready}
	{#if controller.groups.length === 0}
		<EmptyState
			title={m.courses_empty_title()}
			body={m.courses_empty_body()}
			icon={IconBooks}
			tone="neutral"
		/>
	{:else}
		{#snippet yearGroup(group: CourseYearGroup<CatalogCourse>)}
			{@const title = yearGroupTitle(group)}
			{#snippet actions()}
				{@const checkedAll = allChecked(group)}
				<IconButton
					icon={checkedAll ? IconDeselect : IconSelectAll}
					label={checkedAll
						? m.courses_deselect_all({ group: title })
						: m.courses_select_all({ group: title })}
					variant="ghost"
					size="sm"
					disabled={group.courses.length === 0}
					onclick={() => setAll(group, !checkedAll)}
				/>
				{#if controller.canAddTo(group)}
					<Button
						variant="ghost"
						size="sm"
						icon={IconPlus}
						label={m.courses_add_to({ group: title })}
						aria-haspopup="dialog"
						onclick={() => addTo(group)}
					>
						{m.courses_add()}
					</Button>
				{/if}
			{/snippet}
			<ListGroup
				{title}
				description={yearGroupSummary(group, controller.checkedIn(group))}
				size="sm"
				{level}
				{actions}
			>
				{#each group.courses as course (course.code)}
					{@const split = controller.control(course)}
					{@const name = courseName(course.name)}
					{@const checked = controller.isChecked(course.code)}
					{#snippet checkbox()}
						<Checkbox
							{checked}
							onchange={(event) => controller.toggle(course.code, event.currentTarget.checked)}
						/>
					{/snippet}
					{#snippet addedBadge()}
						<Badge tone="accent">{m.courses_added_badge()}</Badge>
					{/snippet}
					<!-- What needs no choice says so: an empty end of the row would read as a question. -->
					{#snippet fixed()}
						{#if split.kind === 'loading'}
							<Spinner size={18} label={m.courses_loading_details()} />
						{:else}
							<span class="fixed">
								{split.kind === 'single' ? m.courses_partition_none() : m.courses_no_lessons()}
							</span>
						{/if}
					{/snippet}
					{#snippet action()}
						{#if split.kind === 'failed'}
							<Button
								variant="ghost"
								size="sm"
								icon={IconArrowClockwise}
								label={m.courses_added_retry_for({ course: name })}
								onclick={() => void controller.retry(course)}
							>
								{m.common_retry()}
							</Button>
						{:else if split.kind === 'choice'}
							{@const value =
								split.label ??
								(split.first === 'stream'
									? m.courses_split_choose()
									: m.courses_split_choose_group())}
							<!-- A selected course still without its split is the one thing left to do here. -->
							<Button
								variant={checked && split.label === null ? 'tonal' : 'ghost'}
								size="sm"
								trailingIcon={IconCaretDown}
								label={m.courses_split_button({ course: name, value })}
								aria-haspopup="dialog"
								onclick={() => pick(course)}
							>
								<span class="split">{value}</span>
							</Button>
						{/if}
					{/snippet}
					<ListRow
						title={name}
						titleLang="it"
						badge={course.added && controller.programme === null ? addedBadge : undefined}
						description={split.kind === 'failed' ? m.courses_added_failed() : courseLine(course)}
						control={checkbox}
						controlStart
						trailing={split.kind === 'choice' || split.kind === 'failed' ? undefined : fixed}
						actions={split.kind === 'choice' || split.kind === 'failed' ? action : undefined}
					/>
				{/each}
			</ListGroup>
		{/snippet}
		{#snippet yearPanel(value: string)}
			{@const group = controller.groups.find((item) => String(item.courseYear) === value)}
			{#if group}
				{@render yearGroup(group)}
			{/if}
		{/snippet}
		{#if paged}
			<div class="years paged">
				<Tabs
					items={yearTabs}
					value={String(openGroup?.courseYear)}
					label={m.courses_years_label()}
					onchange={(value) => onyear?.(value)}
					panel={yearPanel}
				/>
			</div>
		{:else}
			<div class="years">
				{#each controller.groups as group (group.courseYear)}
					{@render yearGroup(group)}
				{/each}
			</div>
		{/if}
	{/if}
{:else if controller.error}
	<ErrorState message={m.courses_error()} {onretry} retrying={controller.loading} />
{:else if controller.plan && controller.plan.length > 0}
	<!-- The plan is in, its lessons and splits still coming: the courses can already be read. -->
	<div class="years" aria-busy="true">
		<p class="progress" role="status">
			<Spinner size={16} />
			{m.courses_loading_details()}
		</p>
		{#each controller.planGroups as group (group.courseYear)}
			<ListGroup
				title={yearGroupTitle(group)}
				description={group.academicYear > 0 ? academicYearLabel(group.academicYear) : undefined}
				size="sm"
				{level}
			>
				{#each group.courses as course (course.code)}
					{#snippet pending()}
						<Skeleton width="22px" height="22px" radius="7px" />
					{/snippet}
					<ListRow
						title={courseName(course.name)}
						titleLang="it"
						description={statusLabel(course)}
						leading={pending}
					/>
				{/each}
			</ListGroup>
		{/each}
	</div>
{:else}
	<div class="years" role="status" aria-busy="true">
		<span class="sr-only">{m.courses_loading()}</span>
		{#each [4, 3] as rows (rows)}
			<div class="placeholder" aria-hidden="true">
				<div class="placeholder-head">
					<Skeleton variant="text" width="30%" />
					<Skeleton variant="text" width="46%" />
				</div>
				{#each { length: rows }, row (row)}
					<div class="placeholder-row">
						<Skeleton width="22px" height="22px" radius="7px" />
						<div class="placeholder-text">
							<Skeleton variant="text" width={row % 2 === 0 ? '72%' : '54%'} />
							<Skeleton variant="text" width="28%" />
						</div>
					</div>
				{/each}
			</div>
		{/each}
	</div>
{/if}

{#if picking}
	<SplitPicker {controller} course={picking} bind:open={pickerOpen} />
{/if}

{#if addingTo}
	{#key addingTo.courseYear}
		<AddCourse {controller} group={addingTo} bind:open={addOpen} />
	{/key}
{/if}

<style>
	.years {
		display: grid;
		gap: 16px;
		inline-size: 100%;
	}

	.years.paged :global([role='tabpanel']) {
		display: grid;
		gap: 16px;
		min-inline-size: 0;
		padding-block-start: var(--sp-4);
		outline-offset: 4px;
	}

	.fixed {
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
		white-space: nowrap;
	}

	/* The chosen split never squeezes the course's name: it cuts short first. */
	.split {
		display: block;
		max-inline-size: 9.5rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.progress {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.placeholder {
		display: grid;
		gap: 2px;
		overflow: hidden;
		border-radius: var(--r-lg);
	}

	.placeholder-head,
	.placeholder-row {
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.placeholder-head {
		display: grid;
		gap: 6px;
		padding: 14px 16px 10px;
	}

	.placeholder-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 60px;
		padding: 10px 16px;
	}

	.placeholder-text {
		flex: 1;
		display: grid;
		gap: 6px;
	}
</style>
