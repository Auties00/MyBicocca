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

	/* Above and below this band of the stage lie the app's toolbar and tab bar on a phone. */
	const BAND_TOP = 22;
	const BAND_BOTTOM = 85;
</script>

<!-- Android's onboarding artwork, drifting around the preview: decorative, so hidden from assistive tech. -->
{#key scene}
	<div class="orbit" aria-hidden="true">
		{#each badges as badge, index (index)}
			<span
				class={[
					'anchor',
					{
						'is-icon': 'icon' in badge,
						'is-grade': 'grade' in badge,
						'is-edge': badge.y < BAND_TOP || badge.y > BAND_BOTTOM
					}
				]}
				style:--x="{badge.x}%"
				style:--y="{badge.y}%"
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
		container-type: inline-size;
	}

	/*
	 * --size is a share of the orbit's width: a percentage, which an anchor's inline size takes from
	 * the orbit as cqw would, and which Chrome before 105 and Safari before 16 know too.
	 */
	.anchor {
		position: absolute;
		inset-block-start: var(--y);
		inset-inline-start: var(--x);
		inline-size: max(34px, var(--size));
		translate: -50% -50%;
		animation: appear 620ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
		animation-delay: var(--enter);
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

	/* On a narrow stage the preview fills it, so only the pieces at the sides stay clear of the app's bars. */
	@container (inline-size < 480px) {
		.anchor.is-edge {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.anchor,
		.disc {
			animation: none;
		}
	}
</style>
