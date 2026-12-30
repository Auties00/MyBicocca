<script lang="ts">
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconPaperPlane from '~icons/ph/paper-plane-tilt';
	import { m } from '#lib/paraglide/messages.js';
	import ActionBar from '#lib/ui/ActionBar.svelte';
	import Button from '#lib/ui/Button.svelte';

	interface Props {
		/** The step on screen, from 0, of `total`; the total is unknown before the rules load. */
		index: number;
		total: number | undefined;
		/** The bar's main button: on to the next step, send the plan, or none at all. */
		action: 'next' | 'submit' | undefined;
		/** The main button is the view's primary action, so it's solid. */
		primary: boolean;
		enabled: boolean;
		/** The next step is loading (the chosen path's rules). */
		advancing: boolean;
		/** Why the plan can't be sent yet, beside Submit. */
		hint: string | undefined;
		onback: () => void;
		onaction: () => void;
	}

	let { index, total, action, primary, enabled, advancing, hint, onback, onaction }: Props =
		$props();

	/* The browser scrolls the checkbox into view, not its row, hence the half row more. */
	const ROW_BELOW_CONTROL = 36;
</script>

<ActionBar foot more={ROW_BELOW_CONTROL} hint={action === 'submit' ? hint : undefined}>
	{#snippet start()}
		{#if index > 0}
			<Button variant="tonal" icon={IconArrowLeft} label={m.ui_back()} onclick={onback} />
		{/if}
	{/snippet}
	<p class="progress">
		{#if total !== undefined && total > 1}
			<span class="dots" aria-hidden="true">
				{#each { length: total }, dot (dot)}
					<span class={['dot', { active: dot === index, done: dot < index }]}></span>
				{/each}
			</span>
		{/if}
		<span class="count">
			{total === undefined
				? m.studyplanedit_step({ current: index + 1 })
				: m.studyplanedit_step_of({ current: index + 1, total })}
		</span>
	</p>
	{#snippet actions()}
		{#if action === 'next'}
			<Button
				variant={primary ? 'solid' : 'tonal'}
				trailingIcon={IconArrowRight}
				disabled={!enabled}
				loading={advancing}
				onclick={onaction}
			>
				{m.studyplanedit_next()}
			</Button>
		{:else if action === 'submit'}
			<Button
				variant={primary ? 'solid' : 'tonal'}
				icon={IconPaperPlane}
				disabled={!enabled}
				onclick={onaction}
			>
				{m.studyplanedit_submit_plan()}
			</Button>
		{/if}
	{/snippet}
</ActionBar>

<style>
	.progress {
		display: flex;
		align-items: center;
		gap: 10px;
		container-type: inline-size;
	}

	.dots {
		display: flex;
		align-items: center;
		gap: 5px;
		overflow: hidden;
	}

	.dot {
		flex: none;
		inline-size: 7px;
		block-size: 7px;
		border-radius: var(--r-pill);
		background: var(--border-strong);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.dot.done {
		background: var(--accent-text);
		opacity: 0.55;
	}

	.dot.active {
		inline-size: 22px;
		background: var(--accent);
	}

	.count {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	@container (width < 240px) {
		.dots {
			display: none;
		}
	}
</style>
