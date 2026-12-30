<script lang="ts">
	import { encodeCode128B } from '../code128.ts';

	interface Props {
		value: string;
		label?: string;
		compact?: boolean;
		/** Alone in its window, to be held up at the till. */
		large?: boolean;
	}

	let { value, label, compact = false, large = false }: Props = $props();
	const encoded = $derived(encodeCode128B(value));
</script>

<div class={['barcode-box', { compact, large }]}>
	{#if label}<p class="barcode-label">{label}</p>{/if}
	{#if encoded}
		<svg
			class="barcode-svg"
			viewBox={`0 0 ${encoded.width} 44`}
			preserveAspectRatio="none"
			role="img"
			aria-label={value}
		>
			<rect width={encoded.width} height="44" fill="#ffffff" />
			{#each encoded.bars as bar, index (`${index}-${bar.x}`)}
				<rect x={bar.x} y="3" width={bar.w} height="38" fill="#111111" />
			{/each}
		</svg>
	{/if}
	<code class="barcode-value" translate="no">{value}</code>
</div>

<style>
	.barcode-box {
		display: grid;
		gap: var(--sp-2);
		padding: var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: #ffffff;
		color: #141414;
		text-align: center;
	}

	.compact {
		padding: var(--sp-2) var(--sp-3);
		gap: var(--sp-1);
	}

	.barcode-label {
		margin: 0;
		color: #4a4a4a;
		font: var(--type-meta);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.barcode-svg {
		display: block;
		width: 100%;
		height: 76px;
		shape-rendering: crispEdges;
	}

	.compact .barcode-svg {
		height: 48px;
	}

	.large .barcode-svg {
		height: 128px;
	}

	.barcode-value {
		margin-inline: auto;
		padding: 0;
		background: transparent;
		color: #141414;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.9rem;
		font-weight: 700;
		letter-spacing: 0.08em;
	}
</style>
