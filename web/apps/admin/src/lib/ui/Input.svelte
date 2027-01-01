<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import type { HTMLInputAttributes, SvelteHTMLElements } from 'svelte/elements';
	import IconSearch from '~icons/material-symbols/search';
	import Self from './Input.svelte';

	interface Props extends Omit<HTMLInputAttributes, 'class' | 'value' | 'size'> {
		label: string;
		value: string;
		/** Leaves the label to screen readers. */
		bare?: boolean;
		icon?: Component<SvelteHTMLElements['svg']>;
		error?: string;
		/** In the field, after the text. */
		end?: Snippet;
	}

	const own = $props.id();
	let {
		label,
		value = $bindable(),
		bare = false,
		icon: Icon,
		error,
		end,
		id = own,
		...rest
	}: Props = $props();
</script>

<div class="input">
	<label for={id} class={{ 'sr-only': bare }}>{label}</label>
	<div class="box">
		{#if Icon}<Icon aria-hidden="true" />{/if}
		<input
			{id}
			type="text"
			autocomplete="off"
			spellcheck="false"
			{...rest}
			class={{ iconed: Icon, ended: end }}
			aria-invalid={error ? true : undefined}
			aria-describedby={error ? `${id}-error` : undefined}
			bind:value
		/>
		{#if end}<div class="end">{@render end()}</div>{/if}
	</div>
	{#if error}<p id="{id}-error" class="error">{error}</p>{/if}
</div>

{#snippet preview()}
	<div style="display: grid; gap: 12px; inline-size: 280px">
		<Self label="Name" value="Ada" />
		<Self label="Search" value="" bare icon={IconSearch} type="search" placeholder="Search" />
		<Self label="Address" value="example" error="It has to start with https://" />
	</div>
{/snippet}

<style>
	.input {
		position: relative;
		display: grid;
		gap: 4px;
		min-inline-size: 0;
	}

	label {
		padding-inline: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.box {
		position: relative;
		display: grid;
		align-items: center;
	}

	.box > :global(svg) {
		position: absolute;
		inset-inline-start: 12px;
		inline-size: 20px;
		block-size: 20px;
		color: var(--text-muted);
		pointer-events: none;
	}

	input {
		inline-size: 100%;
		min-inline-size: 0;
		min-block-size: 40px;
		padding: 7px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		color: var(--text);
		font: var(--type-ui);
	}

	.iconed {
		padding-inline-start: 40px;
	}

	.ended {
		padding-inline-end: 42px;
	}

	.end {
		position: absolute;
		inset-block: 1px;
		inset-inline-end: 1px;
		display: grid;
	}

	input::placeholder {
		color: var(--text-muted);
	}

	@media (hover: hover) {
		input:hover {
			border-color: var(--text);
		}
	}

	input:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	[aria-invalid='true'] {
		border-color: var(--danger);
	}

	.error {
		padding-inline: 2px;
		color: var(--danger);
		font: var(--type-meta);
	}

	@media (pointer: coarse) {
		input {
			min-block-size: 44px;
			font-size: 1rem;
		}
	}
</style>
