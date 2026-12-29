<script lang="ts">
	import Skeleton from '#lib/ui/Skeleton.svelte';

	interface Props {
		/** Whether the bars are seen yet: they take their room before. */
		shown: boolean;
		/** Its place in the list: the subjects are of different lengths. */
		index?: number;
	}

	let { shown, index = 0 }: Props = $props();
</script>

<!-- DiscussionRow, coming: the same lines in the same places and fonts, so that it is as tall in any text
     size and the real one moves nothing under it. -->
<div class={['row', { early: !shown }]}>
	<Skeleton variant="circle" width="36px" />
	<span class="main">
		<span class="subject"><Skeleton variant="text" width="{82 - index * 9}%" /></span>
		<span class="when"><Skeleton variant="text" width="5em" /></span>
		<span class="preview"><Skeleton variant="text" lines={2} /></span>
		<span class="foot"><Skeleton variant="text" width="50%" /></span>
	</span>
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 12px;
		padding: 12px 16px;
	}

	.early > :global(*) {
		visibility: hidden;
	}

	.main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 2px 10px;
		min-inline-size: 0;
	}

	.subject {
		font: var(--type-row-title);
	}

	.when {
		justify-self: end;
		padding-block-start: 2px;
		font: var(--type-meta);
	}

	.preview {
		grid-column: 1 / -1;
		font: var(--type-meta);
		font-size: 0.875rem;
	}

	.foot {
		grid-column: 1 / -1;
		margin-block-start: 2px;
		font: var(--type-meta);
	}

	:global(html[data-large-text]) .main {
		grid-template-columns: minmax(0, 1fr);
	}

	:global(html[data-large-text]) .when {
		justify-self: start;
		order: -1;
	}

	@media (width < 280px) {
		.main {
			grid-template-columns: minmax(0, 1fr);
		}

		.when {
			justify-self: start;
			order: -1;
		}
	}
</style>
