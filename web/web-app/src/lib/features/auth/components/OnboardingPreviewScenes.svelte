<script lang="ts">
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconPlayCircle from '~icons/ph/play-circle';
	import OnboardingDeviceFrame from './OnboardingDeviceFrame.svelte';
	import CalendarPreviewScene from './preview/CalendarPreviewScene.svelte';
	import ElearningPreviewScene from './preview/ElearningPreviewScene.svelte';
	import LibraryPreviewScene from './preview/LibraryPreviewScene.svelte';
	import MensaPreviewScene from './preview/MensaPreviewScene.svelte';
	import ProfilePreviewScene from './preview/ProfilePreviewScene.svelte';
	import ProtectionPreviewScene from './preview/ProtectionPreviewScene.svelte';

	export type PreviewSceneKind =
		| 'welcome'
		| 'theme'
		| 'esse3'
		| 'elearning'
		| 'affluences'
		| 'mensa'
		| 'protection'
		| 'complete';

	interface Props {
		scene: PreviewSceneKind;
		/** Compact Carta emblem used in AddAccount mode instead of full web previews. */
		iconOnly?: boolean;
		/** Optional live timeout label shown in the protection preview during ask_timeout. */
		timeoutLabel?: string;
	}

	let { scene, iconOnly = false, timeoutLabel }: Props = $props();

	let completeHydrated = $state(false);

	$effect(() => {
		if (scene !== 'complete') {
			completeHydrated = false;
			return;
		}
		completeHydrated = false;
		const timer = setTimeout(() => {
			completeHydrated = true;
		}, 850);
		return () => clearTimeout(timer);
	});
</script>

{#if iconOnly}
	<div class="carta-emblem" aria-hidden="true">
		{#if scene === 'esse3'}
			<IconGraduationCap />
		{:else if scene === 'elearning'}
			<IconPlayCircle />
		{:else if scene === 'affluences'}
			<IconBookOpen />
		{:else}
			<IconForkKnife />
		{/if}
	</div>
{:else}
	<OnboardingDeviceFrame>
		{#snippet children(sizeClass)}
			{#if scene === 'welcome'}
				<CalendarPreviewScene {sizeClass} />
			{:else if scene === 'theme'}
				<!-- showsToday=false gives the Today button tonal accent tinting so palette switches stand out immediately -->
				<CalendarPreviewScene {sizeClass} showsToday={false} />
			{:else if scene === 'esse3'}
				<ProfilePreviewScene {sizeClass} />
			{:else if scene === 'elearning'}
				<ElearningPreviewScene {sizeClass} />
			{:else if scene === 'affluences'}
				<LibraryPreviewScene {sizeClass} />
			{:else if scene === 'mensa'}
				<MensaPreviewScene {sizeClass} />
			{:else if scene === 'protection'}
				<ProtectionPreviewScene {sizeClass} {timeoutLabel} />
			{:else}
				<CalendarPreviewScene {sizeClass} loading={!completeHydrated} />
			{/if}
		{/snippet}
	</OnboardingDeviceFrame>
{/if}

<style>
	/* Restrained Carta emblem matching CareerPicker.svelte for AddAccount mode */
	.carta-emblem {
		display: grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
		box-shadow: var(--inner-light);
	}

	.carta-emblem :global(svg) {
		inline-size: 28px;
		block-size: 28px;
	}
</style>
