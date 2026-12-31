<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import {
		MAX_TAG_NAME,
		NEW_PEOPLE_TAG,
		type Rights,
		type Tag
	} from '@mybicocca/lab-server/protocol';
	import { AREAS, covers, withLevel } from '@mybicocca/lab-server/rights';
	import { untrack } from 'svelte';
	import IconTrash from '~icons/ph/trash-fill';
	import { ApiError } from '#lib/api.ts';
	import { HUES } from '#lib/ui/avatar.ts';
	import Button from '#lib/ui/Button.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { AREA_TEXTS } from './areas.ts';
	import { DEMO_TAGS } from './demo.ts';
	import Levels from './Levels.svelte';
	import TagChip from './TagChip.svelte';
	import Self from './TagEditor.svelte';

	interface Props {
		tag: Tag;
		/** What whoever changes it may do themselves. */
		mine: Rights;
		/** How many have it; undefined for one that is being made. */
		holders?: number;
		onsave: (tag: Tag) => Promise<void>;
		onclose: () => void;
		/** Asks before deleting it. */
		ondelete?: () => void;
	}

	let { tag, mine, holders, onsave, onclose, ondelete }: Props = $props();

	const before = untrack(() => tag);
	let name = $state(before.name);
	let hue = $state(before.hue);
	let rights = $state.raw(before.rights);
	let saving = $state(false);
	let badName = $state<string>();
	let problem = $state<string>();

	const changed = $derived(
		name.trim() !== before.name ||
			hue !== before.hue ||
			AREAS.some((area) => rights[area] !== before.rights[area])
	);
	/** A level that needs more elsewhere than this person has can't be given either. */
	const beyond = $derived(!covers(mine, rights));

	/** The button that opened a new one is off now, so the keyboard would be nowhere. */
	const startHere = (field: HTMLElement) => {
		if (untrack(() => holders === undefined)) field.querySelector('input')?.focus();
	};

	async function save() {
		badName = name.trim() ? undefined : 'It needs a name';
		if (badName) return;
		if (!changed && holders !== undefined) return onclose();
		saving = true;
		problem = undefined;
		try {
			await onsave({ id: before.id, name: name.trim(), hue, rights });
			onclose();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (e.status === 409 && e.message.includes('name')) badName = 'Another tag has that name';
			else problem = `It wasn't saved: ${e.message}`;
		} finally {
			saving = false;
		}
	}
</script>

<form
	onsubmit={(e) => {
		e.preventDefault();
		void save();
	}}
>
	<div class="look">
		<div class="name" {@attach startHere}>
			<Input
				label="Name"
				maxlength={MAX_TAG_NAME}
				placeholder="Like “Nav team”"
				bind:value={name}
				error={badName}
				oninput={() => (badName = undefined)}
			/>
		</div>
		<fieldset>
			<legend>Colour</legend>
			<div class="hues">
				{#each HUES as one (one)}
					<label style:--hue={one}>
						<input class="sr-only" type="radio" bind:group={hue} value={one} />
						<span class="hue"><span class="sr-only">Colour {HUES.indexOf(one) + 1}</span></span>
					</label>
				{/each}
			</div>
		</fieldset>
		<div class="sample"><TagChip tag={{ name: name.trim() || 'New tag', hue }} /></div>
	</div>

	<dl>
		{#each AREAS as area (area)}
			<div>
				<dt>{AREA_TEXTS[area].name}</dt>
				<dd class="says">{AREA_TEXTS[area].levels[rights[area]]}</dd>
				<dd>
					<Levels
						{area}
						value={rights[area]}
						most={mine[area]}
						onchange={(level) => (rights = withLevel(rights, area, level))}
					/>
				</dd>
			</div>
		{/each}
	</dl>

	{#if beyond}
		<p class="problem">This needs more than you may do yourself, so you can't give it.</p>
	{:else if problem}
		<p class="problem" role="alert">{problem}.</p>
	{:else if holders}
		<p>
			{holders === 1 ? 'The one person' : `The ${holders} people`} with this tag can do this as soon as
			you save it.
		</p>
	{/if}
	<div class="actions">
		{#if ondelete && before.id !== NEW_PEOPLE_TAG}
			<Button variant="quiet" icon={IconTrash} disabled={saving} onclick={ondelete}>Delete</Button>
		{/if}
		<span></span>
		<Button variant="quiet" disabled={saving} onclick={onclose}>Cancel</Button>
		<Button variant="primary" type="submit" disabled={saving || beyond}>
			{saving ? 'Saving…' : holders === undefined ? 'Make the tag' : 'Save'}
		</Button>
	</div>
</form>

{#snippet preview()}
	{@const done = () => Promise.resolve()}
	{#each [DEMO_TAGS[2], DEMO_TAGS[1]] as one, i (one.id)}
		<div style="max-inline-size: 900px; padding: 18px; background: var(--surface-raised)">
			<Self
				tag={one}
				mine={i ? DEMO_TAGS[1].rights : DEMO_TAGS[0].rights}
				holders={i + 1}
				onsave={done}
				onclose={() => undefined}
				ondelete={() => undefined}
			/>
		</div>
	{/each}
{/snippet}

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
	}

	.look {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 14px 28px;
	}

	.name {
		flex: 0 1 260px;
	}

	fieldset {
		min-inline-size: 0;
	}

	legend {
		padding-inline: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.hues {
		display: flex;
		flex-wrap: wrap;
	}

	.hues label {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 40px;
	}

	.hue {
		inline-size: 20px;
		block-size: 20px;
		border-radius: 50%;
		background: light-dark(oklch(60% 0.12 var(--hue)), oklch(72% 0.11 var(--hue)));
	}

	input:checked + .hue {
		box-shadow:
			0 0 0 3px var(--surface-raised),
			0 0 0 5px var(--text);
	}

	input:focus-visible + .hue {
		outline: 2px solid var(--focus);
		outline-offset: 6px;
	}

	.sample {
		display: flex;
		align-items: center;
		block-size: 40px;
	}

	dl > div {
		display: grid;
		grid-template-columns: 130px minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px 20px;
		padding-block: 9px;
	}

	dl > div + div {
		border-block-start: 1px solid var(--border);
	}

	dt {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.says,
	p {
		max-inline-size: 58ch;
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		color: var(--danger);
	}

	.actions {
		display: flex;
		gap: 8px;
	}

	.actions > span {
		flex: 1;
	}

	@media (max-width: 760px) {
		dl > div {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
