<script lang="ts">
	import type { Snippet } from 'svelte';
	import { CourseFiling, setCourseFiling } from '#lib/features/elearning/filing.svelte.ts';

	let { children }: { children: Snippet } = $props();

	setCourseFiling(new CourseFiling());
</script>

{@render children()}
