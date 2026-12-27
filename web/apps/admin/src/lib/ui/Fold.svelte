<script lang="ts" module>
	import { cubicOut } from 'svelte/easing';
	import { still } from './still.ts';

	const MS = 260;

	/** Unfolds what appears and folds what goes. */
	function fold(node: HTMLElement) {
		const height = node.offsetHeight;
		return {
			duration: still() ? 0 : MS,
			easing: cubicOut,
			css: (t: number) => `overflow: clip; height: ${t * height}px; opacity: ${t}`
		};
	}

	/** Glides along when the content loads or changes, instead of jumping. */
	function follow(content: HTMLElement) {
		const box = content.parentElement!;
		let before: { width: number; height: number } | undefined;
		const watch = new ResizeObserver(() => {
			const now = { width: content.offsetWidth, height: content.offsetHeight };
			if (before && now.width === before.width && !still()) {
				const from = box.offsetHeight === now.height ? before.height : box.offsetHeight;
				box.animate(
					[
						{ overflow: 'clip', height: `${from}px` },
						{ overflow: 'clip', height: `${now.height}px` }
					],
					{ duration: MS, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }
				);
			}
			before = now;
		});
		watch.observe(content);
		return () => watch.disconnect();
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		/** For `aria-controls`. */
		id?: string;
		/** Once it is fully open. */
		onopened?: () => void;
		children: Snippet;
	}

	/** What a button opens below itself. It is only there while it is open. */
	let { open, id, onopened, children }: Props = $props();
</script>

{#if open}
	<div {id} transition:fold onintroend={onopened}>
		<div class="content" {@attach follow}>{@render children()}</div>
	</div>
{/if}

<style>
	/* Margins inside count towards its height. */
	.content {
		display: flow-root;
	}
</style>
