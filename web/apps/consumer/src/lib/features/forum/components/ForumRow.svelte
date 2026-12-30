<script lang="ts">
	import type { MoodleForum } from '@mybicocca/data-api/elearning';
	import Pieces from '#lib/ui/Pieces.svelte';
	import { coursePath } from '#lib/features/course/links.ts';
	import { stripMlang } from '#lib/features/elearning/mlang.ts';
	import { htmlToLine } from '#lib/format/html.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Badge from '#lib/ui/Badge.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import type { CourseSlot } from '#lib/ui/types.ts';
	import { forumKind } from '../forum.ts';
	import { kindIcon, kindRule } from './kinds.ts';

	interface Props {
		courseId: number;
		forum: MoodleForum;
		slot: CourseSlot;
	}

	let { courseId, forum, slot }: Props = $props();

	const language = getLocale();
	const kind = $derived(forumKind(forum));
	const count = $derived(forum.numDiscussions ?? 0);
	const unread = $derived(forum.unreadPostsCount ?? 0);
	const intro = $derived(htmlToLine(stripMlang(forum.intro, language)));
	/* The teacher's words, or how much is in it; empty, that alone counts. */
	const facts = $derived(
		[
			kindRule[kind]?.(),
			count === 0 ? m.forum_row_empty() : m.forum_discussion_count({ count })
		].filter((fact) => fact !== undefined)
	);
</script>

{#snippet unreadPosts()}
	<Badge
		count={unread}
		variant="solid"
		tone="accent"
		label={m.forum_unread_posts({ count: unread })}
	/>
{/snippet}

{#snippet description()}
	{#if count > 0 && intro}{intro}{:else}<Pieces parts={facts} />{/if}
{/snippet}

<ListRow
	title={stripMlang(forum.name, language).trim()}
	{description}
	icon={kindIcon[kind]}
	course={count === 0 ? undefined : slot}
	href={coursePath(courseId, 'forum', forum.id)}
	lines={2}
	badge={unread > 0 ? unreadPosts : undefined}
/>
