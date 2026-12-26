<script lang="ts">
	import type { MoodleForum } from '@mybicocca/data-api/elearning';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconPaperclip from '~icons/ph/paperclip';
	import IconPushPin from '~icons/ph/push-pin-fill';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { coursePath } from '#lib/features/course/links.ts';
	import { stripMlang } from '#lib/features/elearning/mlang.ts';
	import { htmlToLine } from '#lib/format/html.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Button from '#lib/ui/Button.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { discussionId, hasAttachments, lastActivity, latestDiscussions } from '../forum.ts';
	import { forumDiscussionsQuery } from '../queries.ts';
	import PostTime from './PostTime.svelte';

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
		{m.forum_announcements_all()}
		<IconArrowRight aria-hidden="true" />
	</a>
{/snippet}

<ListGroup
	title={name}
	description={total === 0
		? m.forum_announcements_none()
		: m.forum_announcements_count({ count: total })}
	actions={all}
>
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
			<li class="item skeleton" aria-busy="true">
				{#if index === 0}<span class="sr-only">{m.forum_announcements_loading()}</span>{/if}
				{#if gate.visible}
					<Skeleton variant="text" width="90px" height="0.75em" />
					<Skeleton variant="text" width="80%" />
					<Skeleton variant="text" width="60%" height="0.85em" />
				{/if}
			</li>
		{/each}
	{:else if latest.length === 0}
		<li class="note">{m.forum_announcements_empty()}</li>
	{:else}
		{#each latest as announcement (discussionId(announcement))}
			{@const preview = htmlToLine(announcement.message)}
			<li>
				<a
					class={['item', { unread: announcement.numUnread > 0 }]}
					href={coursePath(courseId, 'forum', forum.id, discussionId(announcement))}
				>
					<span class="subject">
						{#if announcement.pinned}
							<IconPushPin class="pin" aria-hidden="true" />
							<span class="sr-only">{m.forum_pinned()}:</span>
						{/if}
						{announcement.subject || announcement.name}
					</span>
					<span class="when">
						{#if announcement.numUnread > 0}
							<span class="new">{m.forum_new()}</span>
						{/if}
						<PostTime at={lastActivity(announcement)} />
					</span>
					{#if preview}<span class="preview" lang="">{preview}</span>{/if}
					<span class="by">
						{announcement.userFullName}
						{#if hasAttachments(announcement)}
							<IconPaperclip aria-hidden="true" />
							<span class="sr-only">{m.forum_has_attachments()}</span>
						{/if}
					</span>
				</a>
			</li>
		{/each}
	{/if}
</ListGroup>

<style>
	/* Rows of the group, drawn as ListRow draws its own. */
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		overflow: clip;
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.item {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 2px 10px;
		padding: 12px 16px;
		border-radius: inherit;
		color: var(--text);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.item:focus-visible {
		outline-offset: -2px;
	}

	@media (hover: hover) {
		a.item:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	a.item:active {
		background: var(--state-press);
	}

	.skeleton {
		gap: 6px;
		min-block-size: 96px;
		padding: 14px 16px;
	}

	.subject {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font: var(--type-row-title);
		letter-spacing: var(--track-row-title);
		text-wrap: pretty;
	}

	.subject :global(.pin) {
		display: inline-block;
		inline-size: 14px;
		block-size: 14px;
		margin-inline-end: 4px;
		vertical-align: -1px;
		color: var(--accent-text);
	}

	.unread .subject {
		font-weight: 700;
	}

	.when {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding-block-start: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.unread .when {
		color: var(--accent-text);
		font-weight: 600;
	}

	.new {
		padding: 1px 7px;
		border-radius: var(--r-pill);
		background: var(--accent);
		color: var(--on-accent);
		font: var(--type-label);
		font-weight: 650;
	}

	.preview {
		grid-column: 1 / -1;
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		color: var(--text-muted);
		font: var(--type-meta);
		font-size: 0.875rem;
	}

	.by {
		grid-column: 1 / -1;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-block-start: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.by :global(svg) {
		inline-size: 14px;
		block-size: 14px;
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

	.all {
		display: inline-flex;
		align-items: center;
		gap: 6px;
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

	:global(html[data-large-text]) .all {
		white-space: normal;
	}

	@media (hover: hover) {
		.all:hover {
			background: var(--state-hover);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.item {
			transition: none;
		}
	}

	/* A name is never cut: in enlarged text and on a phone less than 390 px wide its row grows. */
	:global(html[data-large-text]) .subject {
		display: block;
		-webkit-line-clamp: none;
		line-clamp: none;
	}

	@media (width < 390px) {
		.subject {
			display: block;
			-webkit-line-clamp: none;
			line-clamp: none;
		}
	}

	@media (width < 280px) {
		.item {
			grid-template-columns: minmax(0, 1fr);
		}

		.when {
			order: -1;
		}
	}
</style>
