<script lang="ts" module>
	export { preview };

	/** Two halves of five. */
	const LETTERS = 10;
	const HALF = LETTERS / 2;
	/** Spaces and dashes only help to read a code. */
	const plain = (typed: string) => typed.toUpperCase().replaceAll(/[\s-]/g, '');
</script>

<script lang="ts">
	import Self from './CodeField.svelte';

	interface Props {
		/** Without the dash in the middle. */
		value: string;
		error?: string;
		onchange?: () => void;
	}

	/** A support code in large boxes. They are drawn over one real field, so that pasting and screen readers work. */
	let { value = $bindable(), error, onchange }: Props = $props();

	const id = $props.id();
	let input = $state<HTMLInputElement>();
	let focused = $state(false);
	/** Before which letter the next one comes, and up to where some are selected. */
	let at = $state([0, 0]);

	const code = $derived(plain(value).slice(0, LETTERS));

	const look = () => {
		if (input) at = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
	};

	/** The field's own letters are narrower than the boxes, so it can't tell which one was meant. */
	function aim(event: PointerEvent) {
		const boxes = [...(event.currentTarget as HTMLElement).querySelectorAll('.box')];
		const before = boxes.findIndex((b) => event.clientX < b.getBoundingClientRect().right);
		const place = Math.min(code.length, before < 0 ? LETTERS : before);
		event.preventDefault();
		input?.focus();
		input?.setSelectionRange(place, event.detail > 1 ? code.length : place);
		look();
	}
</script>

<svelte:document onselectionchange={look} />

<div class="field">
	<label for="{id}-code">Support code</label>
	<div class={['boxes', { wrong: error, focused }]} role="presentation" onpointerdown={aim}>
		{#each { length: LETTERS }, i (i)}
			{#if i === HALF}<i class="dash" aria-hidden="true"></i>{/if}
			<span
				class={[
					'box',
					{
						filled: code[i],
						here: focused && at[0] === at[1] && i === Math.min(at[0], LETTERS - 1),
						after: at[0] === LETTERS,
						chosen: focused && i >= at[0] && i < at[1]
					}
				]}
				aria-hidden="true">{code[i] ?? ''}</span
			>
		{/each}
		<input
			id="{id}-code"
			bind:this={input}
			value={code}
			oninput={(e) => {
				const { value: typed, selectionStart } = e.currentTarget;
				const place = plain(typed.slice(0, selectionStart ?? 0)).length;
				value = plain(typed).slice(0, LETTERS);
				// What was left out, like a dash, must not stay in the field.
				e.currentTarget.value = value;
				e.currentTarget.setSelectionRange(place, place);
				look();
				onchange?.();
			}}
			onfocus={() => (focused = true)}
			onblur={() => (focused = false)}
			onselect={look}
			onkeyup={look}
			autocomplete="off"
			autocapitalize="characters"
			spellcheck="false"
			enterkeyhint="search"
			aria-invalid={error ? true : undefined}
			aria-describedby={error ? `${id}-error` : undefined}
		/>
	</div>
	{#if error}<p id="{id}-error" role="alert">{error}.</p>{/if}
</div>

{#snippet preview()}
	<div style="display: grid; gap: 24px; max-inline-size: 640px">
		<Self value="" />
		<Self value="K7QMW" />
		<Self value="K7QMW3XH2B" error="Nobody has this one" />
	</div>
{/snippet}

<style>
	.field {
		display: grid;
		gap: 12px;
		justify-items: center;
		inline-size: 100%;
	}

	label {
		color: var(--text-muted);
		font: var(--type-ui-strong);
	}

	.boxes {
		position: relative;
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr)) 14px repeat(5, minmax(0, 1fr));
		align-items: center;
		gap: 6px;
		inline-size: min(600px, 100%);
		cursor: text;
	}

	.box {
		position: relative;
		display: grid;
		place-items: center;
		aspect-ratio: 5 / 6;
		border-radius: 14px;
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--border-strong);
		color: var(--text);
		font: 700 clamp(1.125rem, 4.6vw, 1.75rem) / 1 var(--font-mono);
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast),
			box-shadow var(--effects-fast);
	}

	.filled {
		border-radius: 22px;
		background: var(--surface-hover);
		box-shadow: inset 0 0 0 1px transparent;
	}

	.here {
		box-shadow: inset 0 0 0 2px var(--accent-text);
	}

	.here::after {
		content: '';
		position: absolute;
		inline-size: 2px;
		block-size: 44%;
		border-radius: 1px;
		background: var(--accent-text);
		animation: blink 1.1s steps(2, jump-none) infinite;
	}

	.here.filled::after {
		inset-inline-start: 12%;
	}

	.here.after::after {
		inset-inline: auto 12%;
	}

	.chosen {
		background: var(--container);
		color: var(--on-container);
	}

	.wrong > .box {
		box-shadow: inset 0 0 0 1.5px var(--danger);
	}

	@keyframes blink {
		to {
			opacity: 0;
		}
	}

	.dash {
		block-size: 3px;
		border-radius: 2px;
		background: var(--border-strong);
	}

	input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		border: 0;
		background: none;
		color: transparent;
		/* Anything smaller makes an iPhone zoom in. */
		font: 400 1rem var(--font-mono);
		caret-color: transparent;
		outline: none;
	}

	input::selection {
		background: none;
	}

	p {
		color: var(--danger);
		font: var(--type-ui);
		text-align: center;
	}

	@media (max-width: 560px) {
		.boxes {
			grid-template-columns: repeat(5, minmax(0, 1fr)) 8px repeat(5, minmax(0, 1fr));
			gap: 4px;
		}

		.box {
			border-radius: 9px;
		}

		.filled {
			border-radius: 14px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.here::after {
			animation: none;
		}
	}
</style>
