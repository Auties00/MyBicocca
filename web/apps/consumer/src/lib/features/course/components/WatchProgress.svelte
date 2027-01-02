<script lang="ts">
	interface Props {
		/** 0 to 1. */
		value: number;
		/** Accessible name ("Visto al 40%"). */
		label: string;
		/** The recording last watched: its bar in the course's hue, the others' quieter. */
		current?: boolean;
	}

	let { value, label, current = false }: Props = $props();

	const clamped = $derived(Math.min(1, Math.max(0, value)));
</script>

<!-- How much of a recording was watched: a thin bar, as the app's other progress bars are. -->
<span
	class={['progress', { current }]}
	role="progressbar"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={100}
	aria-valuenow={Math.round(clamped * 100)}
	style:--value={clamped}
></span>

<style>
	.progress {
		position: relative;
		display: block;
		overflow: hidden;
		block-size: 4px;
		border-radius: var(--r-pill);
		background: var(--track);
	}

	.progress::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: color-mix(in oklch, var(--course-bar, var(--accent)) 55%, var(--track));
		transform: scaleX(var(--value));
		transform-origin: left;
	}

	.current::after {
		background: var(--course-bar, var(--accent));
	}

	/* Chrome before 111 and Safari before 16.2 mix no colours: the hue laid over the track instead. */
	@supports not (color: color-mix(in oklch, red, red)) {
		.progress::after {
			background: var(--course-bar, var(--accent));
			opacity: 0.55;
		}

		.current::after {
			opacity: 1;
		}
	}
</style>
