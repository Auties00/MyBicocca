<script lang="ts">
	import IconBooks from '~icons/ph/books-duotone';
	import IconCaretDown from '~icons/ph/caret-down';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { CourseSelectionController } from '../controller.svelte.ts';
	import { courseName, statusLabel, yearGroupLabel } from '../labels.ts';
	import type { CatalogCourse } from '../queries.ts';
	import SplitPicker from './SplitPicker.svelte';

	interface Props {
		controller: CourseSelectionController;
		/** Loads the courses again after a failure. */
		onretry: () => void;
		/** The level of the year headings, under the page's or the sheet's own title. */
		level?: 2 | 3;
	}

	let { controller, onretry, level = 2 }: Props = $props();

	/** The course whose split is being chosen. */
	let picking = $state.raw<CatalogCourse>();
	let pickerOpen = $state(false);

	function pick(course: CatalogCourse) {
		picking = course;
		pickerOpen = true;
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
		<div class="years">
			{#each controller.groups as group (group.courseYear)}
				<ListGroup title={yearGroupLabel(group)} size="sm" {level}>
					{#each group.courses as course (course.code)}
						{@const split = controller.control(course)}
						{@const name = courseName(course.name)}
						{#snippet checkbox()}
							<Checkbox
								checked={controller.isChecked(course.code)}
								onchange={(event) => controller.toggle(course.code, event.currentTarget.checked)}
							/>
						{/snippet}
						{#snippet single()}
							<span class="single">{m.courses_split_single()}</span>
						{/snippet}
						{#snippet choose()}
							<Button
								variant="ghost"
								size="sm"
								trailingIcon={IconCaretDown}
								label={m.courses_split_button({
									course: name,
									value:
										split.kind === 'choice' && split.label ? split.label : m.courses_split_choose()
								})}
								aria-haspopup="dialog"
								onclick={() => pick(course)}
							>
								<span class={['split', { unset: split.kind === 'choice' && !split.label }]}>
									{split.kind === 'choice' && split.label ? split.label : m.courses_split_choose()}
								</span>
							</Button>
						{/snippet}
						<ListRow
							title={name}
							titleLang="it"
							description={statusLabel(course)}
							control={checkbox}
							controlStart
							trailing={split.kind === 'single' ? single : undefined}
							actions={split.kind === 'choice' ? choose : undefined}
						/>
					{/each}
				</ListGroup>
			{/each}
		</div>
	{/if}
{:else if controller.error}
	<ErrorState message={m.courses_error()} {onretry} retrying={controller.loading} />
{:else}
	<div class="years" role="status" aria-busy="true">
		<span class="sr-only">{m.courses_loading()}</span>
		{#each [4, 3] as rows (rows)}
			<div class="placeholder" aria-hidden="true">
				<div class="placeholder-head"><Skeleton variant="text" width="38%" /></div>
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

<style>
	.years {
		display: grid;
		gap: 16px;
		inline-size: 100%;
	}

	.single {
		color: var(--text-muted);
		font: var(--type-meta);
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

	.split.unset {
		color: var(--accent-text);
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
		padding: 16px;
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
