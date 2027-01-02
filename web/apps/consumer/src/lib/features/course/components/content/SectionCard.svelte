<script lang="ts">
	import IconInfo from '~icons/ph/info';
	import { m } from '#lib/paraglide/messages.js';
	import type { OutlineSection } from '../../content.ts';
	import type { ProgressMap } from '../../video/progress.ts';
	import Fold from '../Fold.svelte';
	import TeacherHtml from '../TeacherHtml.svelte';
	import Blocks from './Blocks.svelte';
	import { sectionFacts } from './moduleMeta.ts';
	import SectionMark from './SectionMark.svelte';

	interface Props {
		card: OutlineSection;
		open: boolean;
		/** Beside the list of sections: the one chosen there, with nothing to open. */
		beside: boolean;
		courseId: number;
		language: string;
		progress: ProgressMap;
		lastSeen: number | undefined;
		now: Date;
		done: boolean;
		/** Rendered only once near the screen: for sections far down a long course. */
		deferred?: boolean;
	}

	let {
		card,
		open = $bindable(),
		beside,
		courseId,
		language,
		progress,
		lastSeen,
		now,
		done,
		deferred = false
	}: Props = $props();

	const title = $derived(card.title ?? m.course_section_fallback({ number: card.ordinal }));
	/* A section the teacher named is in their language; the fallback is the UI's. */
	const lang = $derived(card.title === null ? undefined : '');
</script>

{#snippet contents()}
	<div class="contents">
		{#if card.summary}
			<aside class="callout">
				<IconInfo class="callout-icon" aria-hidden="true" />
				<TeacherHtml html={card.summary} size="sm" />
			</aside>
		{/if}
		{#if card.blocks.length > 0}
			<Blocks blocks={card.blocks} {courseId} {language} {progress} {lastSeen} {now} />
		{:else if !card.summary}
			<p class="nothing">{m.course_section_empty()}</p>
		{/if}
	</div>
{/snippet}

{#if beside}
	<section class="chosen" id="section-{card.section.id}" aria-labelledby="title-{card.section.id}">
		<h3 class="title" id="title-{card.section.id}" {lang}>{title}</h3>
		{@render contents()}
	</section>
{:else}
	<Fold
		id="section-{card.section.id}"
		{title}
		titleLang={lang}
		facts={sectionFacts(card)}
		bind:open
		{deferred}
	>
		{#snippet leading()}<SectionMark number={card.ordinal} {done} />{/snippet}
		{@render contents()}
	</Fold>
{/if}

<style>
	.contents {
		--row-bg: var(--row-tint);
		--row-hover: var(--surface-hover);
		display: grid;
		gap: 16px;
		padding: 2px 10px 12px;
	}

	.chosen {
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.title {
		padding: 18px 20px 14px;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
		overflow-wrap: anywhere;
	}

	.callout {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 12px;
		padding: 14px 16px;
		border-radius: var(--r-md);
		background: var(--course-container);
	}

	.callout :global(.callout-icon) {
		inline-size: var(--icon);
		block-size: var(--icon);
		margin-block-start: 1px;
		color: var(--course-ink);
	}

	.nothing {
		padding: 8px 10px;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
