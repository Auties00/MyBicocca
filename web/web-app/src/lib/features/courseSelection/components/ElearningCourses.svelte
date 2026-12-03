<script lang="ts">
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconGraduationCap from '~icons/ph/graduation-cap-duotone';
	import IconPlus from '~icons/ph/plus';
	import { moodleCourseUrl } from '#lib/features/elearning/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import type { ElearningCoursesController } from '../controller.svelte.ts';
	import { courseName, spaceRoleLabel } from '../labels.ts';
	import type { SpaceEntry } from '../queries.ts';

	interface Props {
		controller: ElearningCoursesController;
		/** Looks the courses up again after a failure. */
		onretry: () => void;
		/** The level of the course headings, under the page's own title. */
		level?: 2 | 3;
	}

	let { controller, onretry, level = 2 }: Props = $props();

	/** "Modulo · 2627-1-F1802Q151-F1802Q15101": what the space is to the course, and its code. */
	function line(space: SpaceEntry, refused: boolean): string {
		if (refused) return m.courses_elearning_needs_browser();
		const role = spaceRoleLabel(space.role, space.suffix, space.own);
		return role === null ? space.course.shortName : `${role} · ${space.course.shortName}`;
	}

	/* A space Moodle won't enrol in from here (it asks a key) opens in the browser instead. */
	async function subscribe(space: SpaceEntry) {
		const enrolled = await controller.subscribe(space);
		if (!enrolled) window.open(moodleCourseUrl(space.course.id), '_blank', 'noopener');
	}
</script>

{#if controller.courses}
	{#if controller.courses.length === 0}
		<EmptyState
			title={m.courses_elearning_none()}
			body={m.courses_elearning_none_selected()}
			icon={IconGraduationCap}
			tone="neutral"
		/>
	{:else}
		<div class="courses">
			{#if controller.pending.length > 0}
				<Button
					variant="tonal"
					icon={IconPlus}
					full
					loading={controller.busy}
					onclick={() => void controller.subscribeAll()}
				>
					{m.courses_elearning_subscribe_all({ count: controller.pending.length })}
				</Button>
			{/if}
			{#each controller.courses as entry (entry.course.code)}
				<ListGroup title={courseName(entry.course.name)} size="sm" {level}>
					{#each entry.spaces as space (space.course.id)}
						{@const status = controller.statusOf(space)}
						{@const name = courseName(space.course.name)}
						{#snippet chip()}
							{#if status === 'enrolled'}
								<StatusChip status="success" label={m.courses_elearning_enrolled()} size="sm" />
							{:else}
								<StatusChip status="neutral" label={m.courses_elearning_closed()} size="sm" />
							{/if}
						{/snippet}
						{#snippet action()}
							{#if status === 'browser'}
								<Button
									variant="ghost"
									size="sm"
									trailingIcon={IconArrowSquareOut}
									href={moodleCourseUrl(space.course.id)}
									label={m.courses_elearning_open_moodle_for({ course: name })}
								>
									{m.courses_elearning_open_moodle()}
								</Button>
							{:else}
								<Button
									variant="tonal"
									size="sm"
									loading={status === 'subscribing'}
									label={m.courses_elearning_subscribe_to({ course: name })}
									onclick={() => void subscribe(space)}
								>
									{m.courses_elearning_subscribe()}
								</Button>
							{/if}
						{/snippet}
						<ListRow
							title={name}
							titleLang="it"
							description={line(space, status === 'browser')}
							lines={status === 'browser' ? 3 : 2}
							trailing={status === 'enrolled' || status === 'closed' ? chip : undefined}
							actions={status === 'enrolled' || status === 'closed' ? undefined : action}
						/>
					{:else}
						<ListRow title={m.courses_elearning_none()} muted />
					{/each}
				</ListGroup>
			{/each}
		</div>
	{/if}
{:else if controller.error}
	<ErrorState message={m.courses_elearning_error()} {onretry} retrying={controller.loading} />
{:else}
	<div class="courses" role="status" aria-busy="true">
		<span class="sr-only">{m.courses_elearning_loading()}</span>
		{#each [0, 1, 2] as group (group)}
			<div class="placeholder" aria-hidden="true">
				<div class="placeholder-row"><Skeleton variant="text" width="46%" /></div>
				<div class="placeholder-row">
					<div class="placeholder-text">
						<Skeleton variant="text" width="64%" />
						<Skeleton variant="text" width="34%" />
					</div>
				</div>
			</div>
		{/each}
	</div>
{/if}

<style>
	.courses {
		display: grid;
		gap: 16px;
		inline-size: 100%;
	}

	.placeholder {
		display: grid;
		gap: 2px;
		overflow: hidden;
		border-radius: var(--r-lg);
	}

	.placeholder-row {
		display: flex;
		align-items: center;
		min-block-size: 56px;
		padding: 10px 16px;
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.placeholder-text {
		flex: 1;
		display: grid;
		gap: 6px;
	}
</style>
