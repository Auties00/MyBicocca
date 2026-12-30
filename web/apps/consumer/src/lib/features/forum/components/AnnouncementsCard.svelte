<script lang="ts">
	import type { MoodleForum } from '@mybicocca/data-api/elearning';
	import IconArrowRight from '~icons/ph/arrow-right';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { coursePath } from '#lib/features/course/links.ts';
	import { stripMlang } from '#lib/features/elearning/mlang.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Button from '#lib/ui/Button.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { discussionId, latestDiscussions } from '../forum.ts';
	import { forumDiscussionsQuery } from '../queries.ts';
	import DiscussionRow from './DiscussionRow.svelte';
	import DiscussionRowSkeleton from './DiscussionRowSkeleton.svelte';

	interface Props {
		courseId: number;
		forum: MoodleForum;
		/** How many of the latest announcements to show. */
		count?: number;
	}

	let { courseId, forum, count = 3 }: Props = $props();

	const discussions = query(() => {
		const scope = session.current;
		return scope && forumDiscussionsQuery(scope, forum.id);
	});

	const name = $derived(stripMlang(forum.name, getLocale()).trim());
	const total = $derived(forum.numDiscussions ?? discussions.data?.discussions.length ?? 0);
	const latest = $derived(latestDiscussions(discussions.data?.discussions ?? [], count));
	const gate = new LoadingGate(
		() => discussions.data === undefined && discussions.status === 'pending'
	);
</script>

<!-- The latest teacher announcements, grouped as the course's other forums are beside them. -->
{#snippet all()}
	<a class="all" href={coursePath(courseId, 'forum', forum.id)}>
		<span>{m.forum_announcements_all()}<span class="sr-only">: {name}</span></span>
		<IconArrowRight aria-hidden="true" />
	</a>
{/snippet}

<ListGroup title={name} actions={all}>
	{#if discussions.data === undefined && discussions.status === 'error' && discussions.error}
		<li class="note problem" role="alert">
			<p>{m.forum_announcements_failed()} {errorMessage(discussions.error)}</p>
			<Button
				size="sm"
				variant="ghost"
				onclick={discussions.refresh}
				loading={discussions.refreshing}
			>
				{m.common_retry()}
			</Button>
		</li>
	{:else if discussions.data === undefined}
		{@const placeholders = Math.min(count, Math.max(total, 1))}
		{#each { length: placeholders }, index (index)}
			<li aria-busy="true">
				{#if index === 0}<span class="sr-only">{m.forum_announcements_loading()}</span>{/if}
				<DiscussionRowSkeleton shown={gate.visible} {index} />
			</li>
		{/each}
	{:else if latest.length === 0}
		<li class="note">{m.forum_announcements_empty()}</li>
	{:else}
		{#each latest as announcement (discussionId(announcement))}
			<li>
				<DiscussionRow
					discussion={announcement}
					href={coursePath(courseId, 'forum', forum.id, discussionId(announcement))}
				/>
			</li>
		{/each}
	{/if}
</ListGroup>

<style>
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		overflow: clip;
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.note {
		padding: 16px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.problem {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 12px;
	}

	/* Its words end where the times under it do, on a head no taller than one without a link; the
	   pill of a hover goes round them. */
	.all {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: -6px -10px -6px 0;
		padding: 6px 10px;
		border-radius: var(--r-pill);
		color: var(--accent-text);
		font: var(--type-ui-strong);
		text-decoration: none;
		white-space: nowrap;
	}

	.all :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	/* Under the title there, on its edge. */
	:global(html[data-large-text]) .all {
		margin-inline-start: -10px;
		white-space: normal;
	}

	@media (hover: hover) {
		.all:hover {
			background: var(--state-hover);
		}
	}
</style>
