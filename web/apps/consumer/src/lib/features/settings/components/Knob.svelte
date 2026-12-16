<script lang="ts">
	interface Props {
		checked: boolean;
	}

	let { checked }: Props = $props();
</script>

<!-- A radio's mark, as the web's are: an empty ring, filled with a check when chosen. -->
<svg class={['knob', { checked }]} viewBox="0 0 24 24" aria-hidden="true">
	<circle class="ring" cx="12" cy="12" r="10" />
	<circle class="fill" cx="12" cy="12" r="11" />
	<path class="check" d="M7.5 12.4l3 3 6-6.4" />
</svg>

<style>
	.knob {
		flex-shrink: 0;
		inline-size: 24px;
		block-size: 24px;
		overflow: visible;
	}

	.ring {
		fill: none;
		stroke: var(--border-strong);
		stroke-width: 1.5;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	.fill {
		fill: var(--accent);
		opacity: 0;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	.check {
		fill: none;
		stroke: var(--on-accent);
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
		stroke-dasharray: 16;
		stroke-dashoffset: 16;
		transition: stroke-dashoffset var(--dur-base) var(--ease-out);
	}

	.checked .ring {
		opacity: 0;
	}

	.checked .fill {
		opacity: 1;
	}

	.checked .check {
		stroke-dashoffset: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.check {
			transition: none;
		}
	}
</style>
