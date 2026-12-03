<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import type { CourseSelectionController, SplitPart } from '../controller.svelte.ts';
	import { courseName } from '../labels.ts';
	import type { CatalogCourse } from '../queries.ts';

	interface Props {
		controller: CourseSelectionController;
		course: CatalogCourse;
		open: boolean;
	}

	let { controller, course, open = $bindable() }: Props = $props();

	/** Not a partition code: the option that shows everyone's lessons. */
	const ALL = '*';

	const parts = $derived(controller.parts(course));

	const titles: Record<SplitPart, () => string> = {
		stream: m.courses_split_stream,
		exerciseGroup: m.courses_split_exercise,
		labGroup: m.courses_split_lab
	};

	/** A single stream with groups has only a group to choose. */
	const title = $derived(
		parts.some(({ part }) => part === 'stream')
			? m.courses_split_title()
			: m.courses_split_title_group()
	);
</script>

<!-- A bottom sheet on phones, a small dialog elsewhere: the stream, then its groups. -->
<Overlay bind:open {title} subtitle={courseName(course.name)} size="sm">
	<div class="parts">
		{#each parts as part (part.part)}
			<RadioGroup
				label={titles[part.part]()}
				hideLabel={parts.length === 1}
				options={[
					...part.options.map((option) => ({ value: option.code, label: option.label })),
					{
						value: ALL,
						label: part.part === 'stream' ? m.courses_split_all() : m.courses_split_all_groups()
					}
				]}
				value={part.chosen ?? ALL}
				onchange={(value) =>
					controller.choose(course, part.part, value === ALL ? undefined : value)}
			/>
		{/each}
		<p class="hint">{m.courses_split_hint()}</p>
	</div>
	{#snippet footer()}
		<Button variant="solid" onclick={() => (open = false)}>{m.courses_split_done()}</Button>
	{/snippet}
</Overlay>

<style>
	.parts {
		display: grid;
		gap: 20px;
	}

	.hint {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}
</style>
