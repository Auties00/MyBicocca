<script lang="ts">
	import IconBell from '~icons/ph/bell';
	import IconBookOpenText from '~icons/ph/book-open-text';
	import IconCalendarBlank from '~icons/ph/calendar-blank';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconPlayCircle from '~icons/ph/play-circle';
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
		graduation: IconGraduationCap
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
				style:--size="{badge.size}cqw"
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

	.disc img {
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
		padding-inline: 0.55em;
		border-radius: 999px;
		background: var(--accent);
		color: var(--on-accent);
		font: var(--type-title-s);
		font-size: clamp(11px, 4.4cqw, 16px);
		font-weight: 600;
		white-space: nowrap;
	}

	.is-grade .disc {
		inline-size: auto;
		aspect-ratio: auto;
		contain: none;
		padding: 0.5em 0.2em;
		border-radius: 999px;
		background: none;
		box-shadow: none;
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
