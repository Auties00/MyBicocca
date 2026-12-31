<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Person, Tag } from '@mybicocca/lab-server/protocol';
	import { covers } from '@mybicocca/lab-server/rights';
	import IconTag from '~icons/ph/tag-bold';
	import Button from '#lib/ui/Button.svelte';
	import type { Crowd } from './crowd.ts';
	import { demoCrowd, demoMembers, DEMO_TAGS } from './demo.ts';
	import TagChip from './TagChip.svelte';
	import Self from './TagPicker.svelte';

	interface Props {
		crowd: Crowd;
		person: Person;
		tags: readonly Tag[];
		/** Something to know about what they may still do. */
		note?: string;
		problem?: string;
		onchange: (tags: string[]) => void;
	}

	/** Which tags someone has. Each change is saved at once. */
	let { crowd, person, tags, note, problem, onchange }: Props = $props();

	const id = $props.id();
	const name = $derived(person.name ?? person.email);
</script>

<Button
	variant="quiet"
	icon={IconTag}
	label="Change the tags of {name}"
	popovertarget="{id}-tags"
/>
<div id="{id}-tags" popover class="pops" role="group" aria-label="Tags of {name}">
	<ul role="list">
		{#each tags as tag (tag.id)}
			{@const beyond = !covers(crowd.me.rights, tag.rights)}
			<li>
				<label class={{ beyond }}>
					<input
						type="checkbox"
						disabled={beyond}
						checked={person.tags.includes(tag.id)}
						onchange={(e) => {
							const on = e.currentTarget.checked;
							onchange(on ? [...person.tags, tag.id] : person.tags.filter((t) => t !== tag.id));
						}}
					/>
					<TagChip {tag} />
					{#if beyond}<small>More than you may do</small>{/if}
				</label>
			</li>
		{/each}
	</ul>
	{#if problem}<p class="problem" role="alert">{problem}.</p>{/if}
	{#if note}<p>{note}</p>{/if}
</div>

{#snippet preview()}
	{@const some = demoCrowd({ ...DEMO_TAGS[2].rights, people: 'edit' })}
	<div style="display: flex; gap: 220px; min-block-size: 220px">
		{#each [demoCrowd(), some] as one, i (i)}
			<Self
				crowd={one}
				person={demoMembers()[1]}
				tags={DEMO_TAGS}
				note={i ? 'The phone they paired can still make changes.' : undefined}
				onchange={() => undefined}
			/>
		{/each}
	</div>
{/snippet}

<style>
	[popover] {
		position: fixed;
		position-area: block-end span-inline-start;
		position-try-fallbacks: flip-block;
		inset: auto;
		inline-size: max-content;
		min-inline-size: 200px;
		max-inline-size: min(320px, calc(100vw - 16px));
		max-block-size: 60dvh;
		margin: 6px 0;
		padding: 8px;
		overflow-y: auto;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui);
	}

	label {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 38px;
		padding-inline: 10px;
		border-radius: var(--r-xs);
	}

	label:not(.beyond):hover {
		background: var(--surface-hover);
	}

	input {
		inline-size: 18px;
		block-size: 18px;
	}

	.beyond > :global(.chip) {
		opacity: 0.6;
	}

	small,
	p {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	p {
		max-inline-size: 34ch;
		margin: 6px 10px;
		text-wrap: pretty;
	}

	.problem {
		color: var(--danger);
	}

	@media (pointer: coarse) {
		label {
			min-block-size: 44px;
		}
	}
</style>
