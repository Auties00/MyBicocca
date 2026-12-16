<script lang="ts">
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCoffee from '~icons/ph/coffee';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconPlayCircle from '~icons/ph/play-circle';
	import OnboardingArtOrbit from './OnboardingArtOrbit.svelte';
	import OnboardingDeviceFrame from './OnboardingDeviceFrame.svelte';
	import CalendarPreviewScene from './preview/CalendarPreviewScene.svelte';
	import CoffeecAppPreviewScene from './preview/CoffeecAppPreviewScene.svelte';
	import ElearningPreviewScene from './preview/ElearningPreviewScene.svelte';
	import LibraryPreviewScene from './preview/LibraryPreviewScene.svelte';
	import MensaPreviewScene from './preview/MensaPreviewScene.svelte';
	import ProfilePreviewScene from './preview/ProfilePreviewScene.svelte';
	import ProtectionPreviewScene from './preview/ProtectionPreviewScene.svelte';

	export type PreviewSceneKind =
		| 'welcome'
		| 'language'
		| 'friends'
		| 'theme'
		| 'esse3'
		| 'elearning'
		| 'affluences'
		| 'mensa'
		| 'coffeecapp'
		| 'protection'
		| 'complete';

	interface Props {
		scene: PreviewSceneKind;
		/** Compact Carta emblem used in AddAccount mode instead of full web previews. */
		iconOnly?: boolean;
		/** Optional live timeout label shown in the protection preview during ask_timeout. */
		timeoutLabel?: string;
		/** The floating artwork around the preview: off where a list beside it needs the room. */
		orbit?: boolean;
	}

	let { scene, iconOnly = false, timeoutLabel, orbit = true }: Props = $props();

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
		{:else if scene === 'coffeecapp'}
			<IconCoffee />
		{:else}
			<IconForkKnife />
		{/if}
	</div>
{:else}
	<div class="scene">
		{#if orbit && scene !== 'theme'}
			<OnboardingArtOrbit {scene} />
		{/if}
		<OnboardingDeviceFrame>
			{#snippet children(sizeClass)}
				{#if scene === 'welcome' || scene === 'language' || scene === 'friends'}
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
				{:else if scene === 'coffeecapp'}
					<CoffeecAppPreviewScene {sizeClass} />
				{:else if scene === 'protection'}
					<ProtectionPreviewScene {sizeClass} {timeoutLabel} />
				{:else}
					<CalendarPreviewScene {sizeClass} loading={!completeHydrated} />
				{/if}
			{/snippet}
		</OnboardingDeviceFrame>
	</div>
{/if}

<style>
	/* The device preview, with the floating artwork around it: the badges are placed against this box. */
	.scene {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 100%;
		block-size: 100%;
		min-inline-size: 0;
		min-block-size: 0;
	}

	/* Restrained Carta emblem for AddAccount mode */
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
