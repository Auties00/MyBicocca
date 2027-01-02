<script lang="ts">
	import Skeleton from '#lib/ui/Skeleton.svelte';

	interface Props {
		rows?: number;
		/** The dense preview, which has no week headings. */
		dense?: boolean;
	}

	let { rows = 4, dense = false }: Props = $props();
</script>

<div class={['skeleton', { dense }]} aria-hidden="true">
	{#if !dense}<span class="heading"><Skeleton variant="text" width="7rem" /></span>{/if}
	{#each { length: rows }, index (index)}
		<div class="row">
			<span class="date">
				<Skeleton width={dense ? '26px' : '34px'} height={dense ? '22px' : '28px'} radius="6px" />
				<Skeleton width="24px" height="9px" radius="3px" />
			</span>
			<span class="rail"></span>
			<span class="card">
				<Skeleton variant="text" width="9rem" />
				<Skeleton variant="text" width={index % 2 === 0 ? '70%' : '55%'} />
				<Skeleton variant="text" width="45%" />
			</span>
		</div>
	{/each}
</div>

<style>
	/* Every size mirrors DeadlineRow, so the timeline replaces the skeleton without a shift. */
	.skeleton {
		display: grid;
		animation: appear var(--dur-base) var(--ease-out) 150ms both;
	}

	.heading {
		display: block;
		padding-inline-start: 4px;
		font: var(--type-overline);
		margin-block-end: var(--sp-3);
	}

	.row {
		--date-w: 52px;
		--rail-w: 24px;
		--gap: 10px;
		--need: calc(136px * var(--text-scale, 1) + 48px);
		--beside: calc(100% - var(--date-w) - var(--rail-w) - 2 * var(--gap));
		--rail: min(var(--rail-w), max(0px, (var(--beside) - var(--need) + 0.2px) * 9999));
		display: flex;
		flex-wrap: wrap;
		gap: 4px var(--gap);
		padding-block-end: 10px;
	}

	.date {
		flex: none;
		inline-size: var(--date-w);
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 6px;
		padding-block-start: 14px;
	}

	.rail {
		flex: none;
		margin-inline: calc((var(--rail) - min(3px, var(--rail))) / 2);
		inline-size: min(3px, var(--rail));
		border-radius: 2px;
		background: var(--hairline);
	}

	.card {
		flex: 1 1 min(100%, max(var(--need) - 0.2px, (var(--need) - var(--beside) - 0.2px) * 9999));
		min-inline-size: 0;
		display: grid;
		gap: 4px;
		padding: 13px 40px 14px 16px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		font: var(--type-meta);
	}

	.card > :global(:first-child) {
		font: 700 0.6875rem / 1.3 var(--font-ui);
	}

	.card > :global(:nth-child(2)) {
		font: var(--type-title-s);
	}

	.dense .row {
		--date-w: 40px;
		--rail-w: 18px;
		--gap: 8px;
		padding-block-end: 8px;
	}

	.dense .date {
		padding-block-start: 10px;
	}

	.dense .card {
		gap: 2px;
		padding: 10px 36px 11px 14px;
		border-radius: var(--r-md);
	}

	.dense .card > :global(:nth-child(2)) {
		font: var(--type-body-strong);
		font-size: 0.9375rem;
		line-height: 1.35;
	}

	@container (width < 360px) {
		.row {
			--date-w: 40px;
			--rail-w: 18px;
			--gap: 8px;
		}
	}

	@media (width < 310px) {
		.row {
			display: block;
		}

		.date,
		.dense .date {
			inline-size: auto;
			display: flex;
			align-items: flex-end;
			padding: 0 4px 6px;
		}

		.rail {
			display: none;
		}

		.card,
		.dense .card {
			padding-inline: 14px;
		}
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}
</style>
