<script lang="ts" module>
	export { preview };

	const WIDEST = 320;
	/** What a dialog can have on a common smaller phone, 780 tall, between its bars. */
	const SMALLER = 714;
</script>

<script lang="ts">
	import Self from './AppDialog.svelte';
	import Phone from './Phone.svelte';

	interface Props {
		title: string;
		/** Plain text. */
		message: string;
		/** Only measures it. */
		hidden?: boolean;
		/** Smaller phones than this one have no room for the end of the text. */
		cut?: boolean;
	}

	/**
	 * How versions of the Android app from before there was a sheet show an announcement, with the
	 * measures of Material's AlertDialog. As there, a long text doesn't scroll.
	 */
	let { title, message, hidden = false, cut = $bindable(false) }: Props = $props();

	let dialog: HTMLElement;
	let text: HTMLElement;
	$effect(() => {
		void [title, message];
		const all = dialog.offsetHeight - text.clientHeight + text.scrollHeight;
		// It is also measured on the laptop's screen, where a dp is not as large.
		const dp = parseFloat(getComputedStyle(dialog).maxInlineSize) / WIDEST;
		cut = all / dp > SMALLER;
	});
</script>

<div class={['scrim', { hidden }]} aria-hidden={hidden || undefined}>
	<div class="dialog" bind:this={dialog}>
		<h3 class={{ empty: !title }}>{title || 'Title'}</h3>
		<p class={{ empty: !message }} bind:this={text}>{message || 'Text'}</p>
		<span class="ok">OK</span>
	</div>
</div>

{#snippet preview()}
	{@const sorry = 'The timetable is not there. We told them, and look at it again tomorrow.'}
	<div style="--phone: 640px; display: flex; flex-wrap: wrap; gap: 20px">
		{#each [['', ''], ['EasyStaff is down', sorry], ['The exam session of January opens later than planned', Array(14)
					.fill(sorry)
					.join(' ')], ['Too long for a phone', Array(24)
					.fill('One line')
					.join('\n\n')]] as const as [head, body] (head)}
			<Phone><Self title={head} message={body} /></Phone>
		{/each}
	</div>
{/snippet}

<style>
	.scrim {
		display: grid;
		background: #0009;
	}

	.hidden {
		visibility: hidden;
	}

	.dialog {
		display: flex;
		flex-direction: column;
		place-self: center;
		box-sizing: border-box;
		min-inline-size: calc(280 * var(--dp));
		max-inline-size: calc(320 * var(--dp));
		/* All but the bars at the top and bottom. */
		max-block-size: calc(100cqh - 66 * var(--dp));
		padding: calc(24 * var(--dp));
		border-radius: calc(28 * var(--dp));
		background: var(--app-surface-container-high);
		color: var(--app-on-surface);
	}

	h3 {
		flex: none;
		margin-block-end: calc(16 * var(--dp));
		font: 400 calc(24 * var(--dp)) / calc(32 * var(--dp)) var(--font-ui);
		overflow-wrap: anywhere;
	}

	p {
		min-block-size: 0;
		margin-block-end: calc(24 * var(--dp));
		color: var(--app-on-surface-variant);
		font: 400 calc(14 * var(--dp)) / calc(20 * var(--dp)) var(--font-ui);
		letter-spacing: calc(0.25 * var(--dp));
		overflow: hidden;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.empty {
		opacity: 0.5;
	}

	.ok {
		flex: none;
		align-self: end;
		padding: calc(10 * var(--dp)) calc(12 * var(--dp));
		color: var(--app-primary);
		font: 500 calc(14 * var(--dp)) / calc(20 * var(--dp)) var(--font-ui);
	}
</style>
