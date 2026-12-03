<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { setupAuthTransitions } from '#lib/features/auth/authTransitions.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	setupAuthTransitions();

	afterNavigate((navigation) => {
		if (navigation.type === 'enter' || document.activeElement !== document.body) return;
		document.querySelector<HTMLElement>('#main h1')?.focus({ preventScroll: true });
	});
</script>

{@render children()}
