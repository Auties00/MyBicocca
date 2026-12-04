<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import { courseGradient, swatchAccent, courseSample, type Swatch } from '../palette.ts';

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
	class={['tint', { swatched: swatch !== undefined }]}
	style:--tint={swatch === undefined
		? undefined
		: swatch === null
			? swatchAccent(courseSample[0])
			: swatchAccent(swatch)}
	style:--fill={swatch === null ? courseGradient : undefined}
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
		--accent: var(--fill, var(--tint));
		--border-strong: var(--tint);
		--on-accent: light-dark(white, oklch(20% 0 0));
	}
</style>
