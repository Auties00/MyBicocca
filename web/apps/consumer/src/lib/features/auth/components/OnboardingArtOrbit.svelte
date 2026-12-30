<script lang="ts">
	import IconBell from '~icons/ph/bell';
	import IconBookOpenText from '~icons/ph/book-open-text';
	import IconCalendarBlank from '~icons/ph/calendar-blank';
	import IconCoffee from '~icons/ph/coffee';
	import IconNfc from '~icons/ph/contactless-payment';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconDrop from '~icons/ph/drop';
	import IconGlobe from '~icons/ph/globe-simple';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconPlayCircle from '~icons/ph/play-circle';
	import IconQrCode from '~icons/ph/qr-code';
	import IconTranslate from '~icons/ph/translate';
	import IconUsersThree from '~icons/ph/users-three';
	import { type OrbitIcon, type OrbitScene, ORBIT_BADGES } from './orbit.ts';

	interface Props {
		scene: OrbitScene;
	}

	let { scene }: Props = $props();

	const ICONS: Record<OrbitIcon, typeof IconBell> = {
		calendar: IconCalendarBlank,
		bell: IconBell,
		lock: IconLockKey,
		play: IconPlayCircle,
		book: IconBookOpenText,
		graduation: IconGraduationCap,
		globe: IconGlobe,
		translate: IconTranslate,
		coffee: IconCoffee,
		drop: IconDrop,
		nfc: IconNfc,
		card: IconCreditCard,
		users: IconUsersThree,
		qr: IconQrCode
	};

	const badges = $derived(ORBIT_BADGES[scene]);
</script>

<!-- Android's onboarding artwork, drifting on the edge of the preview's frame: decorative, so hidden from assistive tech. -->
{#key scene}
	<div class="orbit" aria-hidden="true">
		{#each badges as badge, index (index)}
			<span
				class={['anchor', badge.edge, { 'is-icon': 'icon' in badge, 'is-grade': 'grade' in badge }]}
				style:--at="{badge.at}%"
				style:--size="{badge.size}%"
				style:--delay="{badge.delay}s"
				style:--duration="{badge.duration}s"
				style:--enter="{index * 70}ms"
			>
				<span class="disc">
					{#if 'art' in badge}
						<img src={badge.art} alt="" draggable="false" />
					{:else if 'icon' in badge}
						{@const Icon = ICONS[badge.icon]}
						<Icon />
					{:else}
						<span class="grade">{badge.grade}</span>
					{/if}
				</span>
			</span>
		{/each}
	</div>
{/key}

<style>
	/* Above the device frame, so the pieces at its edges read as stickers on it rather than hidden behind. */
	.orbit {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
	}

	/*
	 * Outside the frame but for --bite, which the app's own margin has free: --room is the space
	 * between the frame's stage and the next words or the screen's edge, --beside and --above what
	 * the frame leaves free in that stage.
	 */
	.anchor {
		--free: calc(var(--beside, 0px) + var(--room, 28px));
		--out: calc(-1 * (100% - var(--bite)));
		position: absolute;
		inline-size: max(24px, min(var(--size), var(--free) + var(--bite) - 4px));
		animation: appear 620ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
		animation-delay: var(--enter);
	}

	.left {
		inset-block-start: var(--at);
		inset-inline-start: 0;
		transform: translate(var(--out), -50%);
	}

	.right {
		inset-block-start: var(--at);
		inset-inline-end: 0;
		transform: translate(calc(-1 * var(--out)), -50%);
	}

	.top,
	.bottom {
		--free: calc(var(--above, 0px) + var(--room, 28px));
		display: none;
		inset-inline-start: var(--at);
	}

	.top {
		inset-block-start: 0;
		transform: translate(-50%, var(--out));
	}

	.bottom {
		inset-block-end: 0;
		transform: translate(-50%, calc(-1 * var(--out)));
	}

	/* The steps' words stand beside the picture, as in OnboardingFlow. */
	@media (width >= 1024px), ((width >= 760px) and (orientation: landscape) and (height < 760px)) {
		.top,
		.bottom {
			display: block;
		}
	}

	/* Size-contained, so a tall piece of art cannot stretch the disc out of round. */
	.disc {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 100%;
		aspect-ratio: 1;
		contain: size;
		border-radius: 50%;
		background: var(--container);
		box-shadow: var(--elev-2);
		animation: drift var(--duration) ease-in-out var(--delay) infinite alternate;
	}

	/* Centred on its own box: a grid track would size a tall piece of art past the disc. */
	.disc img {
		position: absolute;
		inset: 0;
		margin: auto;
		inline-size: 70%;
		block-size: 70%;
		object-fit: contain;
	}

	.is-icon .disc {
		background: var(--accent);
		color: var(--on-accent);
	}

	.is-icon .disc :global(svg) {
		inline-size: 46%;
		block-size: 46%;
	}

	.grade {
		color: var(--on-accent);
		font: var(--type-title-s);
		font-size: clamp(12px, 24cqw, 60px);
		font-weight: 700;
		line-height: 1;
		white-space: nowrap;
	}

	.is-grade .disc {
		background: var(--accent);
	}

	/* The label grows with its disc, so the number reads at any size of the art. */
	.is-grade {
		container-type: inline-size;
	}

	@keyframes appear {
		from {
			opacity: 0;
			scale: 0.6;
		}
	}

	@keyframes drift {
		from {
			transform: translate3d(0, -4%, 0) rotate(-3deg);
		}
		to {
			transform: translate3d(0, 4%, 0) rotate(3deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.anchor,
		.disc {
			animation: none;
		}
	}
</style>
