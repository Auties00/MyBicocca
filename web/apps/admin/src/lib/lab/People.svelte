<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Device, Person, Role } from '@mybicocca/lab-server/protocol';
	import Button from '#lib/ui/Button.svelte';
	import { ApiError, arrange, devices as listDevices, people as listPeople } from './api.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './People.svelte';
	import { when } from './when.ts';

	interface Props {
		lab: Lab;
		/** For previews; asked from the server otherwise. */
		known?: { people: Person[]; devices: Device[] };
	}

	let { lab, known }: Props = $props();

	const { readonly, me, venue } = $derived(lab);

	let people = $state.raw<Person[]>();
	let devices = $state.raw<Device[]>([]);
	let problem = $state<string>();
	/** The editor about to become a viewer. */
	let stopping = $state<string | null>(null);

	const groups = $derived([
		{
			title: 'Editors',
			members: people?.filter((p) => p.role === 'editor') ?? [],
			nobody: ''
		},
		{
			title: 'Viewers',
			members: people?.filter((p) => p.role === 'viewer') ?? [],
			nobody: 'Nobody. People you let in through Cloudflare show up here after their first visit.'
		}
	]);

	async function attempt(what: () => Promise<void>) {
		problem = undefined;
		try {
			await what();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = e.message;
		}
	}

	const load = () =>
		attempt(async () => {
			[people, devices] = known
				? [known.people, known.devices]
				: await Promise.all([listPeople(), listDevices()]);
		});

	const change = (email: string, role: Role) =>
		attempt(async () => {
			stopping = null;
			await arrange({ order: [], roles: [{ email, role }] });
			await load();
		});

	$effect(() => {
		// Someone new may have just come in.
		void venue.people;
		if (!readonly) void load();
	});

	function leftWith(email: string): string {
		const n = devices.filter((d) => d.pairedBy === email).length;
		if (n === 0) return 'They will only be able to look.';
		const which = n === 1 ? 'The phone or computer' : `The ${n} phones or computers`;
		return `${which} they paired can still make changes until you remove ${n === 1 ? 'it' : 'them'} under Phones.`;
	}
</script>

<div class="page">
	<h2>People</h2>
	{#if readonly}
		<p>Only editors can choose who edits.</p>
	{:else}
		<p>
			Cloudflare decides who gets in. Someone new can look at everything here, and change it once
			you make them an editor.
		</p>

		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

		{#if people}
			{#each groups as { title, members, nobody } (title)}
				<section>
					<h3>{title}</h3>
					{#if members.length > 0}
						<ul role="list">
							{#each members as { email, role, always, seenAtMs } (email)}
								<li>
									<div>
										<p class="name">{email}</p>
										<p>
											{stopping === email ? leftWith(email) : `Last seen ${when(seenAtMs)}`}
										</p>
									</div>
									{#if email === me.name}
										<p>You</p>
									{:else if always}
										<p>Always an editor</p>
									{:else if role === 'viewer'}
										<Button variant="quiet" onclick={() => change(email, 'editor')}>
											Make editor
										</Button>
									{:else if stopping === email}
										<span class="choice">
											<Button variant="danger" onclick={() => change(email, 'viewer')}>
												Make viewer
											</Button>
											<Button variant="quiet" onclick={() => (stopping = null)}>Cancel</Button>
										</span>
									{:else}
										<Button variant="quiet" onclick={() => (stopping = email)}>Make viewer</Button>
									{/if}
								</li>
							{/each}
						</ul>
					{:else}
						<p>{nobody}</p>
					{/if}
				</section>
			{/each}
		{/if}
	{/if}
</div>

{#snippet preview()}
	{@const day = 86_400_000}
	{@const person = (name: string, role: Role, days: number, always = false): Person => ({
		email: `${name}@example.org`,
		name: null,
		picture: null,
		role,
		always,
		seenAtMs: Date.now() - days * day
	})}
	<Self
		lab={demoLab()}
		known={{
			people: [
				person('ada', 'editor', 0.1),
				person('editor', 'editor', 0, true),
				person('grace', 'editor', 3, true),
				person('someone.with.a.very.long.address', 'viewer', 9)
			],
			devices: []
		}}
	/>
	<Self lab={demoLab()} known={{ people: [person('editor', 'editor', 0, true)], devices: [] }} />
{/snippet}

<style>
	.page {
		display: grid;
		gap: 16px;
		max-inline-size: 640px;
		margin-inline: auto;
	}

	h3 {
		padding-block: 8px 4px;
		font: var(--type-ui-strong);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		color: var(--danger);
	}

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: end;
		gap: 4px;
		min-block-size: 64px;
		padding-block: 10px;
		border-block-end: 1px solid var(--hairline);
	}

	li div {
		flex: 1 1 200px;
		min-inline-size: 0;
	}

	li > p {
		padding-inline: 12px;
		white-space: nowrap;
	}

	.choice {
		display: flex;
		gap: 4px;
	}

	.name {
		color: var(--text);
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}
</style>
