<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconPhone from '~icons/ph/device-mobile-bold';
	import { AVATAR_INK, avatarColour, hueOf, initials } from './avatar.ts';
	import Self from './Avatar.svelte';

	interface Props {
		/** What stays the same when the name changes: an email, or a device's id. */
		id: string;
		name: string;
		/** Address of their picture, if they have one. */
		picture?: string;
		/** A phone or computer rather than a person. */
		device?: boolean;
		size?: number;
	}

	let { id, name, picture, device = false, size = 32 }: Props = $props();

	let broken = $state<string>();
</script>

<span
	class={['avatar', { device }]}
	style:--size="{size}px"
	style:--ground={device ? 'var(--container)' : avatarColour(hueOf(id))}
	style:--ink={device ? 'var(--on-container)' : AVATAR_INK}
	aria-hidden="true"
>
	{#if device}<IconPhone />
	{:else if picture && broken !== picture}
		<img src={picture} alt="" draggable="false" onerror={() => (broken = picture)} />
	{:else}{initials(name)}{/if}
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
		<Self id="c" name="Phone A" device />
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
		font: 500 calc(var(--size) * 0.42) / 1 var(--font-ui);
		user-select: none;
	}

	.device {
		border-radius: 30%;
	}

	.device :global(svg) {
		inline-size: 62%;
		block-size: 62%;
	}

	img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
</style>
