<script lang="ts" module>
	export { preview };

	/** The size of the letters, of 100 for the whole circle, and how high Roboto's capitals are. */
	const LETTER = 42;
	const CAPITAL = 0.711;
</script>

<script lang="ts">
	import IconPhone from '~icons/material-symbols/smartphone-outline';
	import { AVATAR_INK, avatarColour, hueOf, initials } from './avatar.ts';
	import Self from './Avatar.svelte';
	import Shape from './Shape.svelte';

	interface Props {
		/** What stays the same when the name changes: an email, or a device's id. */
		id: string;
		name: string;
		/** Address of their picture, if they have one. */
		picture?: string;
		/** A phone or computer rather than a person. */
		device?: boolean;
		/** The phone or computer is connected, so its shape turns. */
		connected?: boolean;
		size?: number;
	}

	let { id, name, picture, device = false, connected = false, size = 32 }: Props = $props();

	let broken = $state<string>();
</script>

<span
	class={['avatar', { device }]}
	style:--size="{size}px"
	style:--ground={device ? 'none' : avatarColour(hueOf(id))}
	style:--ink={device ? 'var(--on-label)' : AVATAR_INK}
	aria-hidden="true"
>
	{#if device}
		<Shape of={name} turns={connected} />
		<IconPhone class="icon" />
	{:else if picture && broken !== picture}
		<img src={picture} alt="" draggable="false" onerror={() => (broken = picture)} />
	{:else}
		<!-- Drawn, because a line of text puts its letters on whole pixels and a little off the middle. -->
		<svg class="letters" viewBox="0 0 100 100">
			<text x="50" y={50 + (CAPITAL * LETTER) / 2}>{initials(name)}</text>
		</svg>
	{/if}
</span>

{#snippet preview()}
	{@const face =
		'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"%3E%3Cpath fill="%23cfe3d4" d="M0 0h8v8H0z"/%3E%3Ccircle cx="4" cy="4" r="2" fill="%23a8714b"/%3E%3C/svg%3E'}
	<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
		{#each ['Ada', 'Grace Hopper', 'Edith', 'alan@example.org', 'Joan', 'Mary', 'Radia', 'Karen'] as who (who)}
			<Self id={who} name={who} />
		{/each}
		<Self id="a" name="Ada" picture={face} />
		<Self id="b" name="Broken picture" picture="data:," />
		{#each ['Phone A', 'Phone B', 'Desk PC', 'Old phone'] as phone (phone)}
			<Self id={phone} name={phone} device />
		{/each}
		<Self id="Ada" name="Ada" size={56} />
		<Self id="Ada" name="Ada" size={20} />
	</div>
{/snippet}

<style>
	.avatar {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: var(--size);
		block-size: var(--size);
		overflow: hidden;
		border-radius: 50%;
		background: var(--ground);
		color: var(--ink);
		user-select: none;
	}

	.avatar > :global(*) {
		grid-area: 1 / 1;
	}

	.device {
		--shape: var(--label);
		overflow: visible;
	}

	.device > :global(.icon) {
		z-index: 1;
		inline-size: 50%;
		block-size: 50%;
	}

	img,
	.letters {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	text {
		fill: currentcolor;
		font: 500 42px var(--font-ui);
		text-anchor: middle;
	}
</style>
