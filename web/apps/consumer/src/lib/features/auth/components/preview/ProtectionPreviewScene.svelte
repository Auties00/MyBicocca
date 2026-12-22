<script lang="ts">
	import { onMount } from 'svelte';
	import IconClock from '~icons/ph/clock';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import CalendarPreviewScene from './CalendarPreviewScene.svelte';
	import type { PreviewShellClass } from './PreviewAppShell.svelte';
	import { PREVIEW_STUDENT } from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
		/** Optional live timeout label shown during the timeout configuration substep. */
		timeoutLabel?: string;
	}

	let { sizeClass, timeoutLabel }: Props = $props();

	let filledCount = $state(3);

	onMount(() => {
		const timer = setInterval(() => {
			filledCount = filledCount === 4 ? 2 : filledCount + 1;
		}, 1800);
		return () => clearInterval(timer);
	});
</script>

<!--
	Exact LockScreen.svelte visual layout layered over the subtly blurred real Calendar screen,
	matching the app's real lock screen on phone, tablet, and desktop.
-->
<div class="lock-scene">
	<div class="blurred-app">
		<CalendarPreviewScene {sizeClass} />
	</div>

	<div class="screen">
		<div class="panel">
			<span class="logo"><Wordmark variant="mark" size={44} /></span>
			<h2 class="title">{m.settings_lock_title()}</h2>
			<p class="who">
				<Avatar name={PREVIEW_STUDENT.name} size={24} />
				{m.settings_lock_signed_in({ name: PREVIEW_STUDENT.name })}
			</p>

			<div class="form">
				<div class="field">
					<span class="dots" aria-hidden="true">
						{#each [0, 1, 2, 3] as index (index)}
							<span class={['dot', { filled: index < filledCount }]}></span>
						{/each}
					</span>
				</div>
				<p class="message">{m.settings_lock_hint()}</p>
				<Button variant="solid" full onclick={() => {}}>
					{m.settings_lock_unlock()}
				</Button>
			</div>

			{#if timeoutLabel}
				<span class="timeout-pill">
					<IconClock aria-hidden="true" />
					{timeoutLabel}
				</span>
			{:else}
				<span class="forgot-text">{m.settings_lock_forgot()}</span>
			{/if}
		</div>
	</div>
</div>

<style>
	.lock-scene {
		position: relative;
		inline-size: 100%;
		block-size: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	.blurred-app {
		position: absolute;
		inset: 0;
		filter: blur(12px) saturate(0.75);
		transform: scale(1.04);
		opacity: 0.42;
	}

	/* Exact LockScreen.svelte surface & typography */
	.screen {
		position: relative;
		z-index: 1;
		display: grid;
		place-items: center;
		inline-size: 100%;
		block-size: 100%;
		padding: var(--sp-6) var(--gutter);
		background:
			radial-gradient(90% 60% at 50% 0%, var(--container), transparent 70%),
			color-mix(in oklch, var(--bg) 74%, transparent);
	}

	.panel {
		display: grid;
		justify-items: center;
		gap: var(--sp-3);
		inline-size: min(100%, 340px);
		text-align: center;
	}

	.logo {
		display: flex;
		border-radius: 6px;
		box-shadow: var(--elev-2);
	}

	.title {
		margin: var(--sp-2) 0 0;
		font: var(--type-title-l);
		letter-spacing: var(--track-title-l);
		text-wrap: balance;
	}

	.who {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.form {
		display: grid;
		gap: var(--sp-3);
		inline-size: 100%;
		margin-block-start: var(--sp-4);
	}

	.field {
		display: grid;
		justify-items: center;
		padding: 18px 12px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.dots {
		display: flex;
		gap: 14px;
	}

	.dot {
		inline-size: 14px;
		block-size: 14px;
		border: 1.5px solid var(--border-strong);
		border-radius: 50%;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			border-color var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	.dot.filled {
		border-color: var(--accent);
		background: var(--accent);
		transform: scale(1.1);
	}

	.message {
		margin: 0;
		min-block-size: 1lh;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.forgot-text {
		color: var(--accent-text);
		font: var(--type-ui);
	}

	.timeout-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		border-radius: var(--r-pill);
		background: var(--container);
		color: var(--on-container);
		font: var(--type-ui);
		font-weight: 600;
	}

	.timeout-pill :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}
</style>
