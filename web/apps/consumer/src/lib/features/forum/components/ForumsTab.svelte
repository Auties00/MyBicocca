<script lang="ts">
	import type { MoodleForum } from '@mybicocca/data-api/elearning';
	import IconChatsDuotone from '~icons/ph/chats-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { getCourse } from '#lib/features/course/course.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { announcementsForum, otherForums } from '../forum.ts';
	import { courseForumsQuery } from '../queries.ts';
	import AnnouncementsCard from './AnnouncementsCard.svelte';
	import ForumRow from './ForumRow.svelte';

	const course = getCourse();

	const forums = query(() => {
		const scope = session.current;
		return scope && courseForumsQuery(scope, course.id);
	});

	const featured = $derived(forums.data && announcementsForum(forums.data));
	const others = $derived<MoodleForum[]>(forums.data ? otherForums(forums.data, featured) : []);
	const gate = new LoadingGate(() => forums.data === undefined && forums.status === 'pending');
	const updatedAt = $derived(forums.updatedAt ? new Date(forums.updatedAt) : undefined);
</script>

<svelte:head>
	<title>{m.course_tab_forums()} · {course.title ?? m.course_loading()} · {m.app_name()}</title>
</svelte:head>

{#if forums.error && forums.data}
	<div class="notice">
		<ErrorState
			variant="stale"
			message={errorMessage(forums.error)}
			{updatedAt}
			onretry={forums.refresh}
			retrying={forums.refreshing}
		/>
	</div>
{/if}

{#if forums.status === 'error' && forums.error && forums.data === undefined}
	<ErrorState
		title={m.forum_list_failed()}
		message={errorMessage(forums.error)}
		onretry={forums.refresh}
		retrying={forums.refreshing}
	/>
{:else if forums.data === undefined}
	<!-- Two grouped lists, as the announcements and the other forums will be. The bars take their room before
	     they are seen: enlarged text makes them taller than the rows. -->
	<div
		class={['layout', 'split', { early: !gate.visible }]}
		role="status"
		aria-busy="true"
		aria-label={m.forum_list_loading()}
	>
		{#each [3, 2] as rows, group (group)}
			<div class="group-skeleton">
				<div class="head-skeleton">
					<Skeleton variant="text" width="40%" height="1.2em" />
					<Skeleton variant="text" width="25%" height="0.8em" />
				</div>
				{#each { length: rows }, index (index)}
					<div class="row-skeleton">
						<Skeleton width="40px" height="40px" radius="var(--r-sm)" />
						<span class="lines">
							<Skeleton variant="text" width="{70 - index * 12}%" />
							<Skeleton variant="text" width="45%" height="0.8em" />
						</span>
					</div>
				{/each}
			</div>
		{/each}
	</div>
{:else if forums.data.length === 0}
	<EmptyState
		size="cover"
		icon={IconChatsDuotone}
		title={m.forum_list_empty_title()}
		body={m.forum_list_empty_body()}
	/>
{:else}
	<div class={['layout', { split: featured !== undefined && others.length > 0 }]}>
		{#if featured}
			<AnnouncementsCard courseId={course.id} forum={featured} />
		{/if}
		{#if others.length > 0}
			<ListGroup
				title={featured ? m.forum_list_other_title() : m.forum_list_title()}
				description={m.forum_list_count({ count: others.length })}
			>
				{#each others as forum (forum.id)}
					<ForumRow courseId={course.id} {forum} slot={course.slot} />
				{/each}
			</ListGroup>
		{/if}
	</div>
{/if}

<style>
	.notice {
		margin-block-end: var(--sp-5);
	}

	.layout {
		display: grid;
		gap: var(--sp-6);
		align-items: start;
	}

	@container panel (width >= 820px) {
		.split {
			grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
			gap: var(--sp-7);
		}
	}

	.early :is(.head-skeleton, .row-skeleton) > :global(*) {
		visibility: hidden;
	}

	.group-skeleton {
		display: grid;
		gap: 2px;
	}

	.head-skeleton,
	.row-skeleton {
		border-radius: var(--r-2xs);
		background: var(--surface);
	}

	.head-skeleton {
		display: grid;
		gap: 6px;
		min-block-size: 74px;
		padding: 18px 16px 14px;
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.row-skeleton {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 68px;
		padding: 12px 16px;
	}

	.row-skeleton:last-child {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.lines {
		display: grid;
		flex: 1;
		gap: 6px;
	}
</style>
