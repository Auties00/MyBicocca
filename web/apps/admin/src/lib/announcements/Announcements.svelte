<script lang="ts" module>
	export { preview };

	const CONSOLE = 'https://console.firebase.google.com/project/mybicocca-d862b/config';
	const CONFLICT = 409;

	type Ask = 'show' | 'correct' | 'again' | 'end';
	const ASKS: Record<Ask, { title: string; action: string; text: string }> = {
		show: {
			title: 'Show this to everyone with the Android app?',
			action: 'Show it to everyone',
			text: 'Open apps show it at once. The others show it when someone opens them, some only after an hour. Everyone sees it until they press OK.'
		},
		correct: {
			title: 'Change the text?',
			action: 'Change the text',
			text: "Whoever hasn't pressed OK yet sees the new text. The others won't see it again."
		},
		again: {
			title: 'Show it to everyone again?',
			action: 'Show it again',
			text: 'It also comes back for those who already pressed OK.'
		},
		end: {
			title: 'Stop showing it?',
			action: 'Stop showing it',
			text: "Whoever hasn't opened the app since won't see it any more."
		}
	};
</script>

<script lang="ts">
	import {
		MAX_ANNOUNCEMENT,
		MAX_ANNOUNCEMENT_TITLE,
		type Deed
	} from '@mybicocca/lab-server/protocol';
	import { untrack } from 'svelte';
	import IconShown from '~icons/material-symbols/campaign';
	import IconNone from '~icons/material-symbols/campaign-outline';
	import { ApiError, type AppApi } from '#lib/api.ts';
	import { demoApi, demoDeeds, DEMO_ANNOUNCED } from '#lib/app/demo.ts';
	import Found from '#lib/app/Found.svelte';
	import { Source, watching } from '#lib/app/source.svelte.ts';
	import { sentence } from '#lib/activity/deeds.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { when } from '#lib/when.ts';
	import Self from './Announcements.svelte';
	import AppDialog from './AppDialog.svelte';

	interface Props {
		api: Pick<AppApi, 'announced' | 'announce'>;
		/** What was announced before. */
		deeds: () => Promise<Deed[]>;
		profiles: Crowd['profiles'];
		editable: boolean;
	}

	let { api, deeds, profiles, editable }: Props = $props();

	const PAST = 6;
	const id = $props.id();
	const source = new Source(() => api.announced(), 60_000);
	let past = $state.raw<Deed[]>([]);
	let title = $state('');
	let message = $state('');
	/** What the fields were filled with; what was typed since then stays. */
	let filled = { title: '', message: '' };
	let asking = $state<Ask>();
	/** Stays while the dialog closes. */
	let asked = $state<Ask>('show');
	let said = $state<{ text: string; bad?: boolean }>();
	let cut = $state(false);

	const found = $derived(source.found);
	const now = $derived(found?.announcement);
	const shown = $derived(!!now?.shown);
	const [typedTitle, typedMessage] = $derived([title.trim(), message.trim()]);
	const ready = $derived(
		!!typedTitle &&
			!!typedMessage &&
			typedTitle.length <= MAX_ANNOUNCEMENT_TITLE &&
			typedMessage.length <= MAX_ANNOUNCEMENT
	);
	const changed = $derived(typedTitle !== now?.title || typedMessage !== now?.message);

	async function tellPast() {
		try {
			past = (await deeds()).filter((d) => d.area === 'announcements').slice(0, PAST);
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
		}
	}

	$effect(() => watching(source));
	$effect(() => void tellPast());
	$effect(() => {
		const next = now?.shown
			? { title: now.title, message: now.message }
			: { title: '', message: '' };
		untrack(() => {
			if (title !== filled.title || message !== filled.message) return;
			({ title, message } = filled = next);
		});
	});

	function ask(what: Ask) {
		said = undefined;
		asking = asked = what;
	}

	async function go() {
		const version = found!.version;
		const again = asked === 'show' || asked === 'again';
		try {
			source.found = await api.announce(
				asked === 'end'
					? { version, shown: false }
					: { version, shown: true, again, title: typedTitle, message: typedMessage }
			);
		} catch (e) {
			if (!(e instanceof ApiError) || e.status !== CONFLICT) throw e;
			await Promise.all([source.look(true), tellPast()]);
			said = {
				text: `Nothing changed: ${e.message}. Look at it again, then try once more.`,
				bad: true
			};
			return;
		}
		if (asked !== 'end') filled = { title, message };
		said = {
			text: {
				show: 'Everyone gets to see it now.',
				correct: 'The text is changed.',
				again: 'Everyone gets to see it again.',
				end: "It isn't shown any more."
			}[asked]
		};
		await tellPast();
	}
</script>

<div class="page">
	<header>
		<h1>Announcements</h1>
		<p>
			A message in the middle of the screen, for everyone with the Android app. The iPhone and web
			apps don't show it.
		</p>
	</header>

	<Found {source} from="firebase">
		{#snippet children(found)}
			<div class={['now', { shown }]}>
				{#if shown}<IconShown aria-hidden="true" />{:else}<IconNone aria-hidden="true" />{/if}
				<p>
					{#if shown}
						<b>Shown now: {now?.title}</b><br />{now?.message}
					{:else}
						<b>Nothing is shown now.</b>
						{#if now}The last one was “{now.title}”.{/if}
					{/if}
				</p>
				{#if shown && editable && !found.split}
					<Button onclick={() => ask('end')}>Stop showing it…</Button>
				{:else if now && editable && !found.split}
					<Button onclick={() => ({ title, message } = now)}>Start from it</Button>
				{/if}
			</div>
			{#if said}
				<p class={['said', { bad: said.bad }]} role={said.bad ? 'alert' : 'status'}>{said.text}</p>
			{/if}
			{#if found.split}
				<p>
					Firebase holds other texts for some of the phones, and changing it here would undo that.
					<a href={CONSOLE} target="_blank" rel="external noreferrer">Change it in Firebase</a>
				</p>
			{:else}
				<div class="write">
					{#if editable}
						<form
							class="sheet"
							onsubmit={(e) => {
								e.preventDefault();
								if (ready && (!shown || changed)) ask(shown ? 'correct' : 'show');
							}}
						>
							<Input
								label="Title"
								bind:value={title}
								maxlength={MAX_ANNOUNCEMENT_TITLE}
								spellcheck="true"
								error={typedTitle.length > MAX_ANNOUNCEMENT_TITLE
									? `At most ${MAX_ANNOUNCEMENT_TITLE} letters; this one has ${typedTitle.length}`
									: undefined}
							/>
							<div class="long">
								<label for="{id}-text">Text</label>
								<textarea
									id="{id}-text"
									rows="7"
									maxlength={MAX_ANNOUNCEMENT}
									aria-describedby="{id}-hint"
									bind:value={message}
								></textarea>
								<p id="{id}-hint">
									{#if cut}
										<span class="bad" role="status">
											Too long: smaller phones cut off the end, and it can't be scrolled.
										</span>
									{:else}
										<span>In both languages if it matters: everyone sees the same text.</span>
									{/if}
									<span class={['figures', { bad: typedMessage.length > MAX_ANNOUNCEMENT }]}>
										{message.length} of {MAX_ANNOUNCEMENT}
									</span>
								</p>
							</div>
							<div class="actions">
								{#if shown}
									<Button type="submit" variant="primary" disabled={!ready || !changed}>
										Change the text…
									</Button>
									<Button disabled={!ready} onclick={() => ask('again')}>
										Show to everyone again…
									</Button>
								{:else}
									<Button type="submit" variant="primary" disabled={!ready}>
										Show to everyone…
									</Button>
								{/if}
							</div>
						</form>
						<AppDialog title={typedTitle} message={typedMessage} bind:cut />
					{:else if now}
						<AppDialog title={now.title} message={now.message} />
					{/if}
				</div>
			{/if}
		{/snippet}
	</Found>

	{#if past.length > 0}
		<section>
			<h2>Lately</h2>
			<ul role="list" class="sheet">
				{#each past as deed, i (i)}
					<li>
						<span><b>{nameIn(profiles, deed.by)}</b> {sentence(deed, profiles)}</span>
						<span class="figures">{when(deed.atMs)}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>

<Confirm
	bind:open={() => asking !== undefined, (open) => !open && (asking = undefined)}
	title={ASKS[asked].title}
	action={ASKS[asked].action}
	onconfirm={go}
>
	<p class="ask">{ASKS[asked].text}</p>
	{#if asked !== 'end'}
		<blockquote>
			<b>{typedTitle}</b>
			<p>{typedMessage}</p>
		</blockquote>
	{/if}
</Confirm>

{#snippet preview()}
	{@const quiet = {
		...DEMO_ANNOUNCED,
		announcement: { ...DEMO_ANNOUNCED.announcement!, shown: false }
	}}
	{#each [[demoApi(), true], [demoApi( undefined, { announced: quiet, raced: true } ), true], [demoApi(), false], [demoApi( undefined, { announced: { ...DEMO_ANNOUNCED, split: true } } ), true], [demoApi('closed'), true]] as const as [one, edits], i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self
				api={one}
				editable={edits}
				deeds={() => Promise.resolve(i === 0 ? demoDeeds() : [])}
				profiles={demoCrowd().profiles}
			/>
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
		inline-size: min(920px, 100%);
		margin-inline: auto;
	}

	h1 {
		font: var(--type-title-l);
	}

	h2 {
		margin: 8px 0 10px 4px;
		font: var(--type-title-s);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	header p {
		max-inline-size: 60ch;
		margin-block-start: 4px;
	}

	a {
		color: var(--text);
		text-underline-offset: 3px;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	.sheet {
		min-inline-size: 0;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.now {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) auto;
		align-items: center;
		gap: 14px;
		min-block-size: 60px;
		padding: 12px 14px 12px 18px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.now > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
		color: var(--text-muted);
	}

	.now.shown > :global(svg) {
		color: var(--accent-text);
	}

	.said {
		color: var(--success);
	}

	.said.bad,
	.long .bad {
		color: var(--danger);
	}

	/* The phone and what is written for it are as tall as the window lets them, and no taller
	   than a real one. */
	.write {
		--phone: clamp(560px, 100dvh - 300px, 905px);
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 20px;
	}

	.write > :global(.phone:only-child) {
		grid-column: 1 / -1;
	}

	form {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: 16px;
		padding: 20px;
	}

	.long {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: 4px;
	}

	label {
		padding-inline: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	textarea {
		inline-size: 100%;
		padding: 9px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		color: var(--text);
		font: var(--type-ui);
		resize: none;
	}

	textarea:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	.long p {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 16px;
		padding-inline: 2px;
		font: var(--type-meta);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	ul {
		padding: 6px 20px;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 20px;
		padding-block: 9px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	li + li {
		border-block-start: 1px solid var(--border);
	}

	blockquote {
		max-block-size: 200px;
		margin: 14px 0 0;
		padding: 12px 16px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		overflow-y: auto;
	}

	blockquote p {
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	@media (max-width: 760px) {
		.write {
			/* As wide as the window at most. */
			--phone: min(700px, (100vw - 46px) * 891 / 411 + 14px);
			grid-template-columns: minmax(0, 1fr);
		}

		.write > :global(.phone) {
			justify-self: center;
		}
	}

	@media (max-width: 480px) {
		.now {
			grid-template-columns: 22px minmax(0, 1fr);
		}

		.now > :global(button) {
			grid-column: 2;
			justify-self: start;
		}
	}

	@media (pointer: coarse) {
		textarea {
			font-size: 1rem;
		}
	}
</style>
