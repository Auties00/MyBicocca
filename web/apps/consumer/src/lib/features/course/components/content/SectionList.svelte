<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import type { OutlineSection } from '../../content.ts';
	import { sectionPath } from '../../links.ts';
	import { sectionFacts } from './moduleMeta.ts';
	import SectionMark from './SectionMark.svelte';

	interface Props {
		outline: readonly OutlineSection[];
		courseId: number;
		/** The sections all of whose activities are done. */
		done: ReadonlySet<number>;
		chosen: number | undefined;
	}

	let { outline, courseId, done, chosen }: Props = $props();
</script>

<!-- The course's sections beside the chosen one, which its address names. -->
<nav class="list" aria-label={m.course_index_label()} data-tab-scroll="course-sections">
	<ListGroup>
		{#each outline as card (card.section.id)}
			{@const id = card.section.id}
			<ListRow
				title={card.title ?? m.course_section_fallback({ number: card.ordinal })}
				titleLang={card.title === null ? undefined : ''}
				titleLines="all"
				description={sectionFacts(card)}
				href={sectionPath(courseId, id)}
				selected={id === chosen}
				chevron={false}
				data-section={id}
				data-sveltekit-reset="false"
			>
				{#snippet leading()}<SectionMark number={card.ordinal} done={done.has(id)} />{/snippet}
			</ListRow>
		{/each}
	</ListGroup>
</nav>

<style>
	/* What is chosen in a course has the course's colour. The rows' shadows have room in the padding. */
	.list {
		--container: var(--course-container);
		--on-container: var(--course-ink);
		--top: calc(var(--shell-inset-top) + var(--control-h-lg) + 24px);
		position: sticky;
		inset-block-start: var(--top);
		overflow-y: auto;
		max-block-size: calc(100dvh - var(--top) - 16px);
		margin: -4px;
		padding: 4px;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}

	/* On the chosen row its number would vanish into the fill. */
	.list :global([aria-current] .mark:not(.done)) {
		background: var(--surface);
	}

	@media print {
		.list {
			display: none;
		}
	}
</style>
