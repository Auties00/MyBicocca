<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { expanded } from '#lib/ui/media.ts';

	interface Props {
		onrefresh: () => unknown;
		refreshing: boolean;
		/** Nothing to reload yet: the first load is under way. */
		disabled?: boolean;
	}

	let { onrefresh, refreshing, disabled = false }: Props = $props();
</script>

<!-- In a page's header from 1024 px up; below, a pull reloads (PullToRefresh). -->
{#if expanded.current}
	<IconButton
		icon={IconArrowClockwise}
		label={m.common_refresh()}
		variant="outline"
		loading={refreshing}
		{disabled}
		onclick={() => void onrefresh()}
	/>
{/if}
