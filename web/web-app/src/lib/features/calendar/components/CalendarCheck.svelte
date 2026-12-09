<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import { swatchAccent, type Swatch } from '../palette.ts';

	interface Props extends Omit<
		HTMLInputAttributes,
		'type' | 'checked' | 'class' | 'children' | 'onchange'
	> {
		/** The calendar's colour; null for the colours of its courses; undefined for the app's accent. */
		swatch: Swatch | null | undefined;
		checked: boolean;
		indeterminate?: boolean;
		onchange: (checked: boolean) => void;
	}

	let { swatch, checked, indeterminate = false, onchange, ...rest }: Props = $props();
</script>

<!-- The app's checkbox, in the calendar's colour: ticked, its events show. -->
<span
	class={['tint', { swatched: swatch !== undefined && swatch !== null, neutral: swatch === null }]}
	style:--tint={swatch ? swatchAccent(swatch) : undefined}
>
	<Checkbox
		{...rest}
		{checked}
		{indeterminate}
		onchange={(event) => onchange(event.currentTarget.checked)}
	/>
</span>

<style>
	.tint {
		display: inline-grid;
	}

	.swatched {
		--accent: var(--tint);
		--border-strong: var(--tint);
		--on-accent: light-dark(white, oklch(20% 0 0));
	}

	/* Per-course lessons take no single colour: a flat neutral tonal chip, matching Android. */
	.neutral {
		--accent: light-dark(var(--g5), var(--g6));
		--on-accent: var(--text);
	}

	.neutral :global(.input:checked + .box) {
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
	}
</style>
