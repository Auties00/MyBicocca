<script lang="ts" module>
	export { preview };

	const WIDTH = 411;
	/** What a dialog can have on a common smaller phone, 780 tall, between its bars. */
	const SMALLER = 714;
</script>

<script lang="ts">
	import Self from './AppDialog.svelte';
	/** The demo's calendar, from android/tools/screenshots. */
	import calendar from './calendar.webp';

	interface Props {
		title: string;
		message: string;
		/** Smaller phones than this one have no room for the end of the text. */
		cut?: boolean;
	}

	/**
	 * How the Android app shows an announcement (MainShell.kt), on a phone 411 wide and 891 tall,
	 * with the measures of Material's AlertDialog. As there, a long text doesn't scroll.
	 */
	let { title, message, cut = $bindable(false) }: Props = $props();

	let dialog: HTMLElement;
	let text: HTMLElement;
	$effect(() => {
		void [title, message];
		const all = dialog.offsetHeight - text.clientHeight + text.scrollHeight;
		cut = (all * WIDTH) / dialog.parentElement!.clientWidth > SMALLER;
	});
</script>

<div class="phone" aria-label="How it looks in the app" role="group">
	<div class="screen" style:--behind="url({calendar})">
		<div class="dialog" bind:this={dialog}>
			<h3 class={{ empty: !title }}>{title || 'Title'}</h3>
			<p class={{ empty: !message }} bind:this={text}>{message || 'Text'}</p>
			<span class="ok">OK</span>
		</div>
	</div>
</div>

{#snippet preview()}
	{@const sorry = 'The timetable is not there. We told them, and look at it again tomorrow.'}
	<div style="--phone: 700px; display: flex; flex-wrap: wrap; gap: 20px">
		<Self title="" message="" />
		<Self title="EasyStaff is down" message={sorry} />
		<Self
			title="The exam session of January opens later than planned"
			message={Array(14).fill(sorry).join(' ').slice(0, 1000)}
		/>
		<Self title="Too long for a phone" message={Array(24).fill('One line').join('\n\n')} />
	</div>
{/snippet}

<style>
	.phone {
		inline-size: fit-content;
		padding: 7px;
		border-radius: 40px;
		background: #000;
		box-shadow: 0 0 0 1px var(--border-strong);
	}

	.screen {
		container-type: size;
		display: grid;
		block-size: calc(var(--phone) - 14px);
		aspect-ratio: 411 / 891;
		border-radius: 33px;
		background:
			linear-gradient(#0009, #0009),
			var(--behind) center / cover;
		overflow: clip;
	}

	.dialog {
		/* What the app calls 1 dp, in the size this phone is drawn at. */
		--dp: calc(100cqw / 411);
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
