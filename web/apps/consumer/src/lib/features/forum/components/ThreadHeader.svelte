<script lang="ts">
	import { online } from 'svelte/reactivity/window';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconArrowBendUpLeft from '~icons/ph/arrow-bend-up-left';
	import IconBell from '~icons/ph/bell';
	import IconBellFill from '~icons/ph/bell-fill';
	import IconLock from '~icons/ph/lock-simple';
	import IconPushPin from '~icons/ph/push-pin-fill';
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import IconWifiSlash from '~icons/ph/wifi-slash';
	import { getCourse } from '#lib/features/course/course.svelte.ts';
	import { coursePath } from '#lib/features/course/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import DetailHeader from '#lib/ui/DetailHeader.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import { discussionId as idOf, PENDING_LINE } from '../forum.ts';
	import { getForum } from '../forumState.svelte.ts';
	import { compact, expanded } from '#lib/ui/media.ts';

	interface Props {
		discussionId: number;
		subject: string;
		/** Who opened the discussion, from its posts or the forum's list: known, the discussion is. */
		starter: { name: string; at: number } | undefined;
		replies: number;
		locked: boolean;
		/** Deleted or moved: only the subject is left to show. */
		gone: boolean;
		canReply: boolean;
		/** Whether the student follows it, when this visit knows. */
		following: boolean | undefined;
		followBusy: boolean;
		refreshing: boolean;
		onstar: () => void;
		onfollow: () => void;
		onrefresh: () => void;
		/** Replies to the opening post; missing until the posts load. */
		onreply: (() => void) | undefined;
	}

	let {
		discussionId,
		subject,
		starter,
		replies,
		locked,
		gone,
		canReply,
		following,
		followBusy,
		refreshing,
		onstar,
		onfollow,
		onrefresh,
		onreply
	}: Props = $props();

	const course = getCourse();
	const forum = getForum();
	/* Two panes: the forum's header stays above, so the thread titles itself. */
	const wide = $derived(forum.wide);
	const summary = $derived(forum.discussion(discussionId));
	const forumHref = $derived(coursePath(forum.courseId, 'forum', forum.id));
	const offline = $derived(online.current === false);

	/* Whether a line stands under the page's title: on a phone it holds the tools too. */
	const lined = $derived(
		compact.current || summary?.pinned || locked || replies > 0 || canReply || offline
	);

	/* The forum keeps its own order (pinned first, then by activity), which J and K follow too. */
	const steps = $derived.by(() => {
		const ids = forum.discussions.map(idOf);
		const index = ids.indexOf(discussionId);
		if (index < 0) return undefined;
		const href = (id: number | undefined) =>
			id === undefined ? undefined : coursePath(forum.courseId, 'forum', forum.id, id);
		return { previous: href(ids[index - 1]), next: href(ids[index + 1]) };
	});
</script>

<!-- What is said of the discussion itself: who opened it and when stands over the first post. -->
{#snippet facts()}
	{#if summary?.pinned}
		<span class="flag"><IconPushPin aria-hidden="true" />{m.forum_pinned()}</span>
	{/if}
	{#if locked}
		<span class="flag"><IconLock aria-hidden="true" />{m.forum_locked()}</span>
	{/if}
	{#if replies > 0}
		<span class="count">{m.forum_reply_count({ count: replies })}</span>
	{/if}
{/snippet}

{#snippet tools()}
	{#if starter}
		{#if summary?.canFavourite}
			<IconButton
				icon={summary.starred ? IconStarFill : IconStar}
				label={m.forum_star()}
				pressed={summary.starred}
				variant="outline"
				shortcut={['s']}
				disabled={offline}
				onclick={onstar}
			/>
		{/if}
		{#if forum.canFollow}
			<IconButton
				icon={following ? IconBellFill : IconBell}
				label={m.forum_follow()}
				pressed={following === true}
				variant="outline"
				loading={followBusy}
				disabled={offline}
				onclick={onfollow}
			/>
		{/if}
		{#if expanded.current}
			<IconButton
				icon={IconArrowClockwise}
				label={m.forum_refresh_thread()}
				variant="outline"
				loading={refreshing}
				onclick={onrefresh}
			/>
		{/if}
	{/if}
{/snippet}

<!-- One line: what the discussion is, then what can be done with it. -->
{#snippet line(withTools: boolean)}
	<div class={['line', { replying: canReply && starter }]}>
		<p class={['facts', { none: !summary?.pinned && !locked && replies === 0 }]}>
			{@render facts()}
		</p>
		{#if withTools}<div class="tools">{@render tools()}</div>{/if}
		{#if canReply && starter}
			<Button
				variant="solid"
				icon={IconArrowBendUpLeft}
				aria-keyshortcuts="R"
				disabled={onreply === undefined}
				onclick={onreply}
			>
				{m.forum_reply()}
			</Button>
		{/if}
	</div>
	{#if offline && starter && (summary?.canFavourite || forum.canFollow)}
		<p class="offline" role="status">
			<IconWifiSlash aria-hidden="true" />{m.common_offline_action()}
		</p>
	{/if}
{/snippet}

{#if wide}
	<DetailHeader
		id="thread-{discussionId}-title"
		title={starter === undefined && !gone ? '' : subject}
		loading={{ eyebrow: false, subtitle: false }}
		{steps}
	>
		{#if !gone}<div class="meta">{@render line(true)}</div>{/if}
	</DetailHeader>
{:else}
	<PageHeader
		eyebrow={course.title ?? PENDING_LINE}
		title={subject}
		loading={starter === undefined && !gone ? { subtitle: false } : false}
		back={{ href: forumHref, label: forum.name ?? m.forum_back() }}
		actions={gone || compact.current ? undefined : tools}
		iconActions
		meta={gone || !lined ? undefined : meta}
	/>
{/if}

<!-- A phone's bar holds the title: the tools go in the line under it. -->
{#snippet meta()}
	<div class="meta">{@render line(compact.current)}</div>
{/snippet}

<style>
	/* As tall while it loads as with its buttons. */
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		min-block-size: var(--control-h);
	}

	.facts {
		display: flex;
		flex: 1 1 auto;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		min-inline-size: 0;
	}

	.count {
		color: var(--text-muted);
		font: var(--type-meta);
		font-size: 0.875rem;
	}

	.flag {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 10px 3px 8px;
		border-radius: var(--r-pill);
		background: var(--course-container);
		color: var(--course-ink);
		font: var(--type-label);
		font-weight: 600;
	}

	.flag :global(svg) {
		inline-size: 14px;
		block-size: 14px;
	}

	.tools {
		display: flex;
		gap: 8px;
	}

	/* With "Rispondi" the smallest phones have no room for all of it: the buttons keep one line together. */
	@media (width < 360px) {
		.replying .facts:not(.none) {
			flex-basis: 100%;
		}

		.line > :global(.btn) {
			margin-inline-start: auto;
		}
	}

	.offline {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.offline :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		flex-shrink: 0;
	}

	.meta {
		display: grid;
		gap: 8px;
		inline-size: 100%;
	}
</style>
