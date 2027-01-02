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
	import DiscussionRowSkeleton from './DiscussionRowSkeleton.svelte';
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
	     they are seen, in the fonts of what comes: enlarged text makes both taller. -->
	<div
		class={['layout', 'split', { early: !gate.visible }]}
		role="status"
		aria-busy="true"
		aria-label={m.forum_list_loading()}
	>
		<div class="group-skeleton">
			<div class="head-skeleton">
				<span class="title"><Skeleton variant="text" width="60%" /></span>
				<span class="all"><Skeleton variant="text" width="8rem" /></span>
			</div>
			{#each { length: 3 }, index (index)}
				<div class="discussion"><DiscussionRowSkeleton shown={gate.visible} {index} /></div>
			{/each}
		</div>
		<div class="group-skeleton">
			<div class="head-skeleton">
				<span class="title"><Skeleton variant="text" width="40%" /></span>
			</div>
			{#each { length: 2 }, index (index)}
				<div class="row-skeleton">
					<Skeleton width="40px" height="40px" radius="var(--r-sm)" />
					<span class="lines">
						<Skeleton variant="text" width="{70 - index * 12}%" />
						<Skeleton variant="text" width="45%" height="0.8em" />
					</span>
				</div>
			{/each}
		</div>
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
			<ListGroup title={featured ? m.forum_list_other_title() : m.forum_list_title()}>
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

	/* A storage that may only be slow (ErrorState): nothing to say yet. */
	.notice:empty {
		display: none;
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
	.discussion,
	.row-skeleton {
		border-radius: var(--r-2xs);
		background: var(--surface);
	}

	/* ListGroup's head: what stands beside the title goes under it where they don't both fit. */
	.head-skeleton {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 12px;
		padding: 18px 16px 14px;
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.title {
		flex: 1 1 min(8rem, 100%);
		font: var(--type-title-m);
	}

	.all {
		font: var(--type-ui-strong);
	}

	.row-skeleton {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 68px;
		padding: 12px 16px;
	}

	.discussion:last-child,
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
