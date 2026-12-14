<script lang="ts">
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconX from '~icons/ph/x';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { compact } from '#lib/ui/media.ts';
	import type { Icon } from '#lib/ui/types.ts';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import LanguageSwitch from './LanguageSwitch.svelte';

	interface TopBarProps {
		visible: boolean;
		canGoBack: boolean;
		showWordmark?: boolean;
		showLanguage?: boolean;
		segmentFills: readonly number[];
		disabled?: boolean;
		/** Rendered inside the desktop split rail rather than spanning the full viewport. */
		embedded?: boolean;
		/** Aligns the top bar to a narrower column (e.g. AddAccount card). */
		narrow?: boolean;
		onback: () => void;
		onclose?: () => void;
	}

	interface DockProps {
		primaryLabel: string;
		primaryIcon?: Icon;
		primaryTrailingIcon?: Icon;
		primaryLoading?: boolean;
		primaryDisabled?: boolean;
		secondaryLabel?: string;
		secondaryDisabled?: boolean;
		onprimary: () => void;
		onsecondary?: () => void;
	}

	interface Props {
		variant: 'topbar' | 'dock';
		topbar?: TopBarProps;
		dock?: DockProps;
	}

	let { variant, topbar, dock }: Props = $props();
</script>

{#if variant === 'topbar' && topbar}
	{@const hasLeadingButton = topbar.visible && (topbar.canGoBack || Boolean(topbar.onclose))}
	{@const hasTrailingSlot =
		(topbar.visible && Boolean(topbar.onclose) && topbar.canGoBack) || Boolean(topbar.showLanguage)}
	<header class={['topbar', { embedded: topbar.embedded, narrow: topbar.narrow }]}>
		<div class={['topbar-inner', { 'no-end': topbar.embedded && !hasTrailingSlot }]}>
			<div class={['slot', 'start', { 'flush-icon': hasLeadingButton }]}>
				{#if topbar.visible && topbar.canGoBack}
					<IconButton
						icon={IconArrowLeft}
						label={m.onboarding_back()}
						disabled={topbar.disabled}
						onclick={topbar.onback}
					/>
				{:else if topbar.visible && topbar.onclose}
					<IconButton
						icon={IconX}
						label={m.onboarding_close()}
						disabled={topbar.disabled}
						onclick={topbar.onclose}
					/>
				{:else if topbar.showWordmark}
					<Wordmark size="md" />
				{/if}
			</div>

			{#if topbar.visible && topbar.segmentFills.length > 0}
				<div
					class="segments"
					role="progressbar"
					aria-valuemin={0}
					aria-valuemax={topbar.segmentFills.length}
					aria-valuenow={topbar.segmentFills.reduce((sum, f) => sum + f, 0)}
				>
					{#each topbar.segmentFills as fill, idx (idx)}
						<span class="segment-track">
							<span
								class="segment-fill"
								style:transform={`scaleX(${Math.max(0, Math.min(1, fill))})`}
							></span>
						</span>
					{/each}
				</div>
			{:else}
				<div class="segments" aria-hidden="true"></div>
			{/if}

			{#if !topbar.embedded || hasTrailingSlot}
				<div
					class={[
						'slot',
						'end',
						{ 'flush-end': topbar.visible && Boolean(topbar.onclose) && topbar.canGoBack }
					]}
				>
					{#if topbar.visible && topbar.onclose && topbar.canGoBack}
						<IconButton
							icon={IconX}
							label={m.onboarding_close()}
							disabled={topbar.disabled}
							onclick={topbar.onclose}
						/>
					{:else if topbar.showLanguage}
						<LanguageSwitch />
					{/if}
				</div>
			{/if}
		</div>
	</header>
{:else if variant === 'dock' && dock}
	{@const hasSecondary = Boolean(dock.secondaryLabel && dock.onsecondary)}
	<div class={['actions-bar', { split: hasSecondary }]}>
		<div class="primary-wrap">
			<Button
				variant="solid"
				size="lg"
				full
				icon={dock.primaryIcon}
				trailingIcon={dock.primaryTrailingIcon}
				loading={dock.primaryLoading}
				disabled={dock.primaryDisabled}
				onclick={dock.onprimary}
			>
				{dock.primaryLabel}
			</Button>
		</div>
		{#if hasSecondary}
			<div class="secondary-wrap">
				<Button
					variant={compact.current ? 'ghost' : 'outline'}
					size="lg"
					full
					disabled={dock.primaryLoading || dock.secondaryDisabled}
					onclick={dock.onsecondary}
				>
					{dock.secondaryLabel}
				</Button>
			</div>
		{/if}
	</div>
{/if}

<style>
	.topbar {
		flex-shrink: 0;
		inline-size: 100%;
		padding-inline: var(--gutter);
	}

	.topbar.embedded {
		padding-inline: 0;
	}

	.topbar-inner {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		max-inline-size: 760px;
		min-block-size: 52px;
		margin-inline: auto;
	}

	.topbar.narrow .topbar-inner {
		max-inline-size: 520px;
	}

	.topbar.embedded .topbar-inner {
		max-inline-size: none;
		min-block-size: 44px;
	}

	.topbar.embedded .topbar-inner.no-end {
		grid-template-columns: auto minmax(0, 1fr);
		gap: 14px;
	}

	.slot {
		display: flex;
		align-items: center;
		min-inline-size: 36px;
	}

	.slot.flush-icon {
		margin-inline-start: -8px;
	}

	.slot.end {
		justify-content: flex-end;
	}

	.slot.flush-end {
		margin-inline-end: -8px;
	}

	.segments {
		display: flex;
		align-items: center;
		gap: 6px;
		inline-size: 100%;
		max-inline-size: 320px;
		justify-self: center;
	}

	.topbar.embedded .segments {
		max-inline-size: none;
		justify-self: stretch;
	}

	.segment-track {
		position: relative;
		flex: 1;
		block-size: 3px;
		overflow: hidden;
		border-radius: var(--r-pill);
		background: var(--hairline-strong);
	}

	.segment-fill {
		position: absolute;
		inset: 0;
		border-radius: var(--r-pill);
		background: var(--accent);
		transform-origin: left center;
		transition: transform 340ms var(--spring-standard);
	}

	/* Carta action row: thumb-friendly full-width stack on phones, inline pair on tablet & desktop. */
	.actions-bar {
		display: flex;
		flex-direction: column;
		gap: 8px;
		inline-size: 100%;
	}

	.primary-wrap,
	.secondary-wrap {
		display: flex;
	}

	@media (width >= 600px) {
		.actions-bar {
			flex-direction: row;
			flex-wrap: wrap;
			align-items: center;
			gap: 10px;
		}

		.primary-wrap,
		.secondary-wrap {
			flex: 0 1 auto;
		}

		.primary-wrap :global(.btn),
		.secondary-wrap :global(.btn) {
			inline-size: auto;
		}
	}
</style>
