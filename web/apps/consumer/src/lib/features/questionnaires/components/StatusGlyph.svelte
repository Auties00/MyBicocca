<script lang="ts" module>
	import IconCheck from '~icons/ph/check-bold';
	import IconHourglass from '~icons/ph/hourglass-medium';
	import IconNotePencil from '~icons/ph/note-pencil';
	import IconWarning from '~icons/ph/warning-bold';
	import type { Icon } from '#lib/ui/types.ts';
	import type { ActivityStatus } from '../model.ts';

	/* A glyph per status, so the colour is never the only cue. */
	const ICONS: Record<ActivityStatus, Icon> = {
		todo: IconNotePencil,
		partial: IconHourglass,
		done: IconCheck,
		misconfigured: IconWarning
	};
</script>

<script lang="ts">
	interface Props {
		status: ActivityStatus;
		size?: number;
	}

	let { status, size = 40 }: Props = $props();

	const Glyph = $derived(ICONS[status]);
</script>

<!-- A tonal chip, as the app's icon chips are. -->
<span class={['glyph', status]} style:--size="{size}px" aria-hidden="true">
	<Glyph class="icon" />
</span>

<style>
	.glyph {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		inline-size: var(--size);
		block-size: var(--size);
		border-radius: calc(var(--size) * 0.3);
		background: var(--glyph-bg);
		color: var(--glyph-fg);
	}

	.glyph :global(.icon) {
		position: relative;
		inline-size: calc(var(--size) * 0.5 * var(--icon-scale));
		block-size: calc(var(--size) * 0.5 * var(--icon-scale));
	}

	.todo {
		--glyph-bg: var(--container-press);
		--glyph-fg: var(--on-container);
	}

	/* The plain warning container all but vanishes on a dark row. */
	.partial {
		--glyph-bg: color-mix(in oklch, var(--warning-solid) 28%, var(--warning-container));
		--glyph-fg: var(--on-warning-container);
	}

	.done {
		--glyph-bg: var(--track);
		--glyph-fg: var(--text-muted);
	}

	.misconfigured {
		--glyph-bg: var(--danger-container);
		--glyph-fg: var(--on-danger-container);
	}
</style>
