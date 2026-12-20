<script lang="ts">
	import IconPlay from '~icons/ph/play-fill';
	import { session } from '#lib/data/session.svelte.ts';
	import { thumbnailUrl } from '../video/stream.svelte.ts';

	interface Props {
		/** Known once the recording was played; resolving it here would log a view in Moodle. */
		entryId: string | null;
		/** Width asked of Kaltura, in pixels. */
		width?: number;
	}

	let { entryId, width = 640 }: Props = $props();

	const source = $derived(thumbnailUrl(session.current, entryId, width) ?? null);
	let loaded = $state<string | null>(null);
	let failed = $state<string | null>(null);
</script>

<span class="thumbnail">
	<!-- Until Kaltura's frame arrives, or where it has none: the course's tint and a play mark. -->
	<span class="placeholder" aria-hidden="true"><IconPlay /></span>
	{#if source !== null && failed !== source}
		<img
			src={source}
			alt=""
			{width}
			height={Math.round((width * 10) / 16)}
			loading="lazy"
			decoding="async"
			class={{ shown: loaded === source }}
			onload={() => (loaded = source)}
			onerror={() => (failed = source)}
		/>
	{/if}
</span>

<style>
	.thumbnail {
		position: absolute;
		inset: 0;
		display: block;
		background: color-mix(in oklch, var(--course-container) 70%, var(--surface-sunken));
	}

	.placeholder {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: color-mix(in oklch, var(--course-ink) 70%, transparent);
	}

	.placeholder :global(svg) {
		inline-size: 28%;
		max-inline-size: 36px;
		block-size: auto;
	}

	img {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity var(--dur-slow) var(--ease-out);
	}

	img.shown {
		opacity: 1;
	}
</style>
