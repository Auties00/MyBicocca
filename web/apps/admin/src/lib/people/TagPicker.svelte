<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Person, Tag } from '@mybicocca/lab-server/protocol';
	import { covers } from '@mybicocca/lab-server/rights';
	import IconTag from '~icons/material-symbols/sell-outline';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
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
		/** Makes them an admin, or takes it back. Only for those who may. */
		onadmin?: (admin: boolean) => void | Promise<void>;
	}

	/** Which tags someone has, and whether they are an admin. Each change is saved at once. */
	let { crowd, person, tags, note, problem, onchange, onadmin }: Props = $props();

	const id = $props.id();
	const name = $derived(person.name ?? person.email);
	let raising = $state(false);
</script>

<Button
	id="{id}-open"
	variant="quiet"
	icon={IconTag}
	label="Change what {name} may do"
	popovertarget="{id}-tags"
/>
<div id="{id}-tags" popover class="pops" role="group" aria-label="What {name} may do">
	{#if onadmin}
		<label>
			<input
				type="checkbox"
				checked={person.admin}
				onchange={(e) => {
					if (person.admin) return void onadmin(false);
					// Only once they are sure.
					e.currentTarget.checked = false;
					raising = true;
				}}
			/>
			<TagChip />
			<small>Everything, always</small>
		</label>
		<hr />
	{/if}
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
	{#if person.admin}<p>Their tags count again once they are no longer an admin.</p>{/if}
	{#if problem}<p class="problem" role="alert">{problem}.</p>{/if}
	{#if note}<p>{note}</p>{/if}
</div>
{#if onadmin}
	<Confirm
		bind:open={
			() => raising,
			(open) => {
				raising = open;
				// The menu it was asked from is closed by now.
				if (!open) document.getElementById(`${id}-open`)?.focus();
			}
		}
		title="Make {name} an admin?"
		action="Make admin"
		onconfirm={() => onadmin(true)}
	>
		<p class="sure">
			They may then do everything here: show announcements to everyone, delete recordings, and add
			or remove admins{crowd.me.person?.fixed ? '' : ', you included'}.
		</p>
	</Confirm>
{/if}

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
				onadmin={i ? undefined : () => undefined}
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

	hr {
		margin: 4px 10px;
		border: 0;
		border-block-start: 1px solid var(--border);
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

	.sure {
		max-inline-size: none;
		margin: 0;
		font: var(--type-ui);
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
