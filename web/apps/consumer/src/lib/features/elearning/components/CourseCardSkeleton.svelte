<script lang="ts">
	import Skeleton from '#lib/ui/Skeleton.svelte';

	interface Props {
		/** Draws a deadline row at the foot, as some cards have. */
		deadlines?: boolean;
	}

	let { deadlines = false }: Props = $props();
</script>

<div class="card" aria-hidden="true">
	<div class="box">
		<div class="head">
			<Skeleton width="36px" height="36px" radius="var(--r-md)" />
			<div class="lines">
				<Skeleton variant="text" width="70%" />
				<Skeleton variant="text" width="45%" />
			</div>
		</div>
		<div class="middle"><Skeleton height="4px" radius="var(--r-pill)" /></div>
		<div class={['body', { deadlines }]}>
			{#if deadlines}<Skeleton variant="text" width="80%" />{/if}
		</div>
	</div>
</div>

<style>
	/* The rows of a course card, the gap below included: the list's grid lines them up. */
	.card {
		display: grid;
		grid-row: span 4;
		grid-template-rows: subgrid;
		row-gap: 0;
	}

	.box {
		display: grid;
		grid-row: 1 / 4;
		grid-template-rows: subgrid;
		row-gap: 0;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: start;
		gap: 12px;
		padding: 16px 16px 10px;
		font: var(--type-row-title);
	}

	.lines {
		display: grid;
		gap: 6px;
	}

	.middle {
		padding: 0 16px 14px;
	}

	.body.deadlines {
		padding: 14px 16px;
		border-block-start: 1px solid var(--hairline);
		font: var(--type-ui);
	}
</style>
