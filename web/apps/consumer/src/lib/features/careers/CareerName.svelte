<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** The career's short name, as `careerShortLabels` gives it. */
		label: string;
		open: boolean;
	}

	let { label, open }: Props = $props();
</script>

<!-- Every career control names a career in two lines: its short name, then whether it is open. -->
<span class="career">
	<span class="name">{label}</span>
	<span class="state">{open ? m.common_career_open() : m.common_career_closed()}</span>
</span>

<style>
	.career {
		display: grid;
		min-inline-size: 0;
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.state {
		color: var(--text-muted);
		font: var(--type-label);
		font-weight: 400;
	}
</style>
