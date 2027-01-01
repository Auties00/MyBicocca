<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { diagnosticId } from '@mybicocca/lab-server/protocol';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import IconGo from '~icons/material-symbols/arrow-forward';
	import IconCode from '~icons/material-symbols/badge-outline';
	import { ask, NOT_A_CODE } from '#lib/support/asked.ts';
	import Frame from '#lib/ui/Frame.svelte';
	import Self from './SupportCard.svelte';

	const id = $props.id();
	let code = $state('');
	let wrong = $state(false);

	function look(event: SubmitEvent) {
		event.preventDefault();
		wrong = !diagnosticId(code);
		if (wrong) return;
		ask(code);
		void goto(resolve('/(site)/support'));
	}
</script>

<!-- @component Looks up the code from a bug report, on the Support page. -->
<Frame look="support" aria-labelledby="{id}-title">
	<header>
		<h2 id="{id}-title">Support</h2>
		<span>last 90 days</span>
	</header>
	<form onsubmit={look}>
		<label class={['field', { wrong }]}>
			<span class="sr-only">Support code</span>
			<IconCode aria-hidden="true" />
			<input
				bind:value={code}
				oninput={() => (wrong = false)}
				placeholder="ABCDE-12345"
				maxlength={24}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				enterkeyhint="go"
				aria-invalid={wrong || undefined}
				aria-describedby={wrong ? `${id}-wrong` : undefined}
			/>
		</label>
		<button disabled={!code.trim()} aria-label="Look it up"><IconGo aria-hidden="true" /></button>
	</form>
	{#if wrong}<p id="{id}-wrong" role="alert">{NOT_A_CODE}.</p>{/if}
</Frame>

{#snippet preview()}
	<div style="inline-size: 340px"><Self /></div>
{/snippet}

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-block-size: 24px;
	}

	h2 {
		color: var(--text);
		font: var(--type-title-s);
		font-size: 1.0625rem;
	}

	form {
		position: relative;
	}

	.field {
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: 44px;
		padding-inline: 14px 44px;
		border: 1px solid color-mix(in srgb, var(--warning) 20%, transparent);
		border-radius: 16px;
		background: color-mix(in srgb, var(--surface-sunken) 90%, transparent);
		cursor: text;
		transition: border-color 150ms;
	}

	.field:hover {
		border-color: color-mix(in srgb, var(--warning) 40%, transparent);
	}

	.field:focus-within {
		border-color: var(--accent-text);
	}

	.field.wrong {
		border-color: var(--danger);
	}

	.field > :global(svg) {
		flex: none;
		inline-size: 20px;
		block-size: 20px;
	}

	input {
		inline-size: 100%;
		min-inline-size: 0;
		border: 0;
		background: none;
		color: var(--text);
		font: 400 0.8125rem / 20px var(--font-mono);
		text-transform: uppercase;
	}

	input:focus {
		outline: none;
	}

	input::placeholder {
		color: color-mix(in srgb, var(--text-muted) 75%, transparent);
	}

	button {
		position: absolute;
		inset: 7px 7px auto auto;
		display: grid;
		place-items: center;
		inline-size: 30px;
		block-size: 30px;
		border-radius: 10px;
		background: var(--container);
		color: var(--on-container);
		transition: opacity 150ms;
	}

	button:disabled {
		opacity: 0;
		pointer-events: none;
	}

	button > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	button:hover {
		background: var(--container-hover);
	}

	p {
		margin-block-start: -6px;
		color: var(--danger);
	}

	/* Anything smaller makes an iPhone zoom in. */
	@media (pointer: coarse) {
		input {
			font-size: 1rem;
		}
	}
</style>
