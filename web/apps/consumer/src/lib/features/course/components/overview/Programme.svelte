<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { ProgrammePart } from '../../syllabus.ts';

	interface Props {
		parts: readonly ProgrammePart[];
	}

	let { parts }: Props = $props();

	/* A numbering the teacher wrote ("1. Introduzione", "Parte 2 -") gives way to the page's own. */
	const title = (text: string) =>
		text.replace(
			/^(?:(?:parte|part|modulo|module|unità|unit)\s+(?:\d+|[ivx]+)[.):\s-]*|(?:\d+|[ivx]+)[.):-])\s*/i,
			''
		) || text;
</script>

<ol class="parts">
	{#each parts as part, index (index)}
		<li class="part">
			<p class="number" aria-hidden="true">{m.course_part_kicker({ number: index + 1 })}</p>
			{#if part.title}
				<!-- The syllabus is the teacher's, in whatever language they wrote it. -->
				<h4 class="title" lang="">{title(part.title)}</h4>
			{/if}
			{#if part.items.length > 0}
				<ul class="topics" lang="">
					{#each part.items as item, at (at)}
						<li>{item}</li>
					{/each}
				</ul>
			{/if}
		</li>
	{/each}
</ol>

<style>
	.parts {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.part {
		display: grid;
		gap: 4px;
		min-inline-size: 0;
		padding-block: 16px;
	}

	.part + .part {
		border-block-start: 1px solid var(--hairline);
	}

	.part:first-child {
		padding-block-start: 0;
	}

	.part:last-child {
		padding-block-end: 0;
	}

	.number {
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: anywhere;
	}

	.topics {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 6px 0 0;
		padding: 0;
		list-style: none;
	}

	.topics li {
		padding: 5px 12px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		font: var(--type-ui);
		font-weight: 450;
		overflow-wrap: anywhere;
	}
</style>
