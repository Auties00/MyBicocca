<script lang="ts" module>
	export { preview };

	const CONSOLE = 'https://console.firebase.google.com/project/mybicocca-d862b/config';
	const CONFLICT = 409;
	const PAST = 6;

	/** What the switch says; `version` still needs to know which. */
	type Kind = 'everyone' | 'nightly' | 'release' | 'version';
	const KINDS: { value: Kind; text: string }[] = [
		{ value: 'everyone', text: 'Everyone' },
		{ value: 'nightly', text: 'Nightlies' },
		{ value: 'release', text: 'Releases' },
		{ value: 'version', text: 'A version' }
	];
	const kindOf = (to: Audience): Kind => (isVersionName(to) ? 'version' : (to as Kind));

	type View = 'android' | 'web' | 'older';
	const BLANK = { title: '', html: '' };
	const same = (a: typeof BLANK, b: typeof BLANK) =>
		a.title.trim() === b.title.trim() && a.html === b.html;
</script>

<script lang="ts">
	import { isVersionName } from '@mybicocca/lab-server/audience';
	import { lettersIn, readHtml, whyNot, writeText } from '@mybicocca/lab-server/html';
	import {
		MAX_ANNOUNCEMENT,
		MAX_ANNOUNCEMENT_TITLE,
		type Aimed,
		type Announced,
		type Audience,
		type Deed,
		type UsedVersion
	} from '@mybicocca/lab-server/protocol';
	import { tick, untrack } from 'svelte';
	import IconShown from '~icons/material-symbols/campaign';
	import IconNone from '~icons/material-symbols/campaign-outline';
	import { ApiError, type AppApi } from '#lib/api.ts';
	import { demoApi, demoDeeds, DEMO_AIMED } from '#lib/app/demo.ts';
	import Detail from '#lib/app/Detail.svelte';
	import Found from '#lib/app/Found.svelte';
	import { insightsFrom, type Source } from '#lib/app/source.svelte.ts';
	import { sentence } from '#lib/activity/deeds.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import Button from '#lib/ui/Button.svelte';
	import Combo from '#lib/ui/Combo.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Segments from '#lib/ui/Segments.svelte';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import Split from '#lib/ui/Split.svelte';
	import { when } from '#lib/when.ts';
	import Self from './Announcements.svelte';
	import AppDialog from './AppDialog.svelte';
	import AppSheet from './AppSheet.svelte';
	import {
		except,
		isLive,
		live,
		named,
		question,
		shownTo,
		whom,
		type Ask,
		type Question
	} from './audiences.ts';
	import Editor from './Editor.svelte';
	import Laptop from './Laptop.svelte';
	import Phone from './Phone.svelte';
	import { inEditor } from './picture.ts';
	import { choices } from './versions.ts';
	import WebDialog from './WebDialog.svelte';

	interface Props {
		api: Pick<AppApi, 'announce' | 'sendImage' | 'usedVersions' | 'builtVersions'>;
		source: Source<Announced>;
		/** What was announced before. */
		deeds: () => Promise<Deed[]>;
		profiles: Crowd['profiles'];
		editable: boolean;
	}

	let { api, source, deeds, profiles, editable }: Props = $props();

	const id = $props.id();
	let past = $state.raw<Deed[]>([]);
	let used = $state.raw<UsedVersion[]>([]);
	let built = $state.raw<string[]>([]);
	let searching = $state(false);

	let kind = $state<Kind>('everyone');
	let version = $state('');
	let title = $state('');
	let html = $state('');
	/** What the fields were filled with; what was typed since then stays. */
	let filled = BLANK;
	/** What was typed for an audience before another one was chosen. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing shows it
	const drafts = new Map<Audience, typeof BLANK>();

	let asking = $state(false);
	/** These stay while the dialog closes. */
	let asked = $state<Ask>('show');
	let askedFor = $state.raw<Audience>('everyone');
	let words = $state.raw<Question>();
	let said = $state<{ text: string; bad?: boolean }>();

	let view = $state<View>('android');
	let cut = $state(false);
	let writing = $state<HTMLElement>();

	const found = $derived(source.found);
	const all = $derived(found ? [found.everyone, ...found.others] : []);
	const lives = $derived(found ? live(found) : []);
	const first = $derived(lives.at(0));
	const figures = $derived.by(() => {
		if (!found) return source.problem ? [] : null;
		if (!first) return [];
		const more = lives.length > 1 ? `, and ${lives.length - 1} more for some phones` : '';
		return [{ value: first.announcement!.title, text: shownTo(first) + more, words: true }];
	});
	const to = $derived<Audience | null>(
		kind !== 'version' ? kind : isVersionName(version.trim()) ? (version.trim() as Audience) : null
	);
	const at = (audience: Audience | null): Aimed | undefined =>
		audience ? all.find((one) => one.to === audience) : undefined;
	const theirs = $derived(at(to));
	const shown = $derived(!!theirs && isLive(theirs));
	/** What is written for them now, also if another condition comes first. */
	function writtenFor(audience: Audience | null): typeof BLANK {
		const now = at(audience)?.announcement;
		return now?.shown ? { title: now.title, html: now.html } : BLANK;
	}

	const typedTitle = $derived(title.trim());
	const blocks = $derived(readHtml(html, inEditor));
	const message = $derived(writeText(blocks));
	const letters = $derived(lettersIn(blocks));
	const wrong = $derived(blocks.length > 0 ? whyNot(blocks) : null);
	const ready = $derived(
		!!to &&
			!theirs?.picked &&
			!!typedTitle &&
			typedTitle.length <= MAX_ANNOUNCEMENT_TITLE &&
			whyNot(blocks) === null
	);
	const changed = $derived(!same({ title, html }, writtenFor(to)));
	const others = $derived(found && to ? except(found, to) : null);
	const seen = $derived(view === 'web' && to !== 'everyone' ? 'android' : view);
	const readable = $derived(all.filter((one) => one.announcement));
	/** What someone who can't change anything looks at. */
	let looking = $state(0);
	const looked = $derived((readable[looking] ?? readable[0])?.announcement);

	async function tellPast() {
		try {
			past = (await deeds()).filter((d) => d.area === 'announcements').slice(0, PAST);
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
		}
	}

	/** Only to choose from, so it is no trouble if GitHub or the usage data doesn't answer. */
	async function tellVersions() {
		if (searching || built.length > 0) return;
		searching = true;
		const [tags, usage] = await Promise.allSettled([api.builtVersions(), api.usedVersions()]);
		// Together, or the list would move while someone chooses from it.
		if (tags.status === 'fulfilled') built = tags.value;
		if (usage.status === 'fulfilled') used = usage.value;
		searching = false;
	}

	$effect(() => void tellPast());
	$effect(() => {
		void found;
		untrack(() => {
			if (same({ title, html }, filled)) fill(writtenFor(to));
		});
	});

	function fill(next: typeof BLANK) {
		filled = next;
		// The same text again would lose the cursor.
		if (title !== next.title) title = next.title;
		if (html !== next.html) html = next.html;
	}

	/** Chooses for whom to write. What was typed goes along, unless they have a text already. */
	function aimAt(next: { kind?: Kind; version?: string }) {
		const typed = { title, html };
		const touched = !same(typed, filled);
		if (to && touched) drafts.set(to, typed);
		else if (to) drafts.delete(to);
		({ kind = kind, version = version } = next);
		if (kind === 'version') void tellVersions();
		if (!to) return;
		said = undefined;
		const [draft, now] = [drafts.get(to), writtenFor(to)];
		fill(now);
		if (draft) ({ title, html } = draft);
		else if (touched && same(now, BLANK)) ({ title, html } = typed);
	}

	async function edit(one: Audience) {
		aimAt({ kind: kindOf(one), version: isVersionName(one) ? one : version });
		await tick();
		writing?.scrollIntoView({ block: 'nearest' });
		document.getElementById(`${id}-title`)?.focus({ preventScroll: true });
	}

	function ask(what: Ask, audience: Audience) {
		if (!found) return;
		said = undefined;
		[asked, askedFor, words] = [what, audience, question(what, audience, found)];
		asking = true;
	}

	async function go() {
		const stops = asked === 'end' || asked === 'free';
		const typed = { title: typedTitle, html };
		const target = { version: found!.version, to: askedFor };
		try {
			source.found = await api.announce(
				stops
					? { ...target, shown: false }
					: { ...target, ...typed, shown: true, again: asked !== 'correct' }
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
		if (!stops) {
			for (const [audience, draft] of drafts) if (same(draft, typed)) drafts.delete(audience);
			fill(writtenFor(askedFor));
		}
		said = { text: words!.done };
		await tellPast();
	}
</script>

{#snippet views()}
	<Segments
		label="Look at it in"
		wide
		options={[
			{ value: 'android', text: 'Android' },
			{ value: 'web', text: 'Web', disabled: editable && to !== 'everyone' },
			{ value: 'older', text: 'Older' }
		]}
		value={seen}
		onchange={(next) => (view = next)}
	/>
{/snippet}

{#snippet device(title: string, html: string, message: string)}
	{#if seen === 'web'}
		<Laptop>
			<WebDialog {title} {html} />
			<AppDialog {title} {message} hidden bind:cut />
		</Laptop>
	{:else}
		<Phone>
			{#if seen === 'android'}<AppSheet {title} {html} />{/if}
			<AppDialog {title} {message} hidden={seen !== 'older'} bind:cut />
		</Phone>
	{/if}
{/snippet}

<Detail
	look={first ? 'message' : 'silent'}
	icon={first ? IconShown : IconNone}
	shape="sunny"
	title="Announcements"
	{figures}
	about="A message that opens over the app until someone presses OK. Everyone with the Android or web app gets the same one, or some Android phones get one of their own. The iPhone app doesn't show any."
	sources={[source]}
	--width="920px"
>
	<Found {source} from="firebase">
		{#snippet children(found)}
			<section aria-label="Shown now">
				<ul role="list" class="now m-rows">
					{#each all as one, i (i)}
						{@const { announcement: what, condition, picked, behind } = one}
						<li class={{ live: isLive(one) }}>
							<ShapeBadge
								shape={isLive(one) ? 'sunny' : 'cookie4'}
								icon={isLive(one) ? IconShown : IconNone}
							/>
							<div>
								<h2>{named(one)}</h2>
								{#if picked}
									<p>An experiment or a rollout in Firebase picks what they see.</p>
								{:else if !what?.shown}
									<p>
										{#if one.to === 'everyone'}
											{found.others.some(isLive)
												? 'Nothing, except for the phones below.'
												: 'Nothing is shown now.'}
											{#if what}The last one was “{what.title}”.{/if}
										{:else}
											Nothing, not even the one for everyone.
										{/if}
									</p>
								{:else}
									<p class="what"><b>{what.title}</b> {what.message}</p>
									{#if behind}<p>Nobody sees it, because “{behind}” comes first.</p>{/if}
								{/if}
								{#if !one.to && condition}
									<p>
										Found by <code>{condition.expression}</code>
									</p>
								{/if}
							</div>
							<div class="actions">
								{#if !editable}
									{#if what && readable.length > 1}
										<Button
											pressed={looked === what}
											onclick={() => (looking = readable.indexOf(one))}
										>
											Look at it
										</Button>
									{/if}
								{:else if !one.to || picked}
									<a href={CONSOLE} target="_blank" rel="external noreferrer">Open Firebase</a>
								{:else if what?.shown}
									{@const audience = one.to}
									{#if audience !== to}
										<Button onclick={() => edit(audience)}>Edit</Button>
									{/if}
									<Button onclick={() => ask('end', audience)}>Stop showing it…</Button>
								{:else if one.to !== 'everyone'}
									{@const audience = one.to}
									<Button onclick={() => ask('free', audience)}>Let them see it…</Button>
								{:else if what}
									<Button
										onclick={() => {
											aimAt({ kind: 'everyone' });
											({ title, html } = what);
										}}
									>
										Start from it
									</Button>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
				{#if found.others.length > 0}
					<p class="note">
						Phones with their own don't see the one for everyone, not even after they press OK.
					</p>
				{/if}
			</section>
			{#if said}
				<p class={['said', { bad: said.bad }]} role={said.bad ? 'alert' : 'status'}>{said.text}</p>
			{/if}
			{#if editable}
				<div class={['write', { web: seen === 'web' }]} bind:this={writing}>
					<div class="for">
						<Segments
							label="Who it is for"
							wide
							options={KINDS}
							value={kind}
							onchange={(kind) => aimAt({ kind })}
						/>
					</div>
					<div class="sheet form">
						{#if kind === 'version'}
							<Combo
								label="Version of the Android app"
								choices={searching ? [] : choices(built, used, all)}
								note={searching
									? 'Looking for the versions…'
									: built.length === 0
										? 'Not all versions could be loaded. You can still type one.'
										: undefined}
								placeholder="Choose one, or type it"
								maxlength={40}
								error={version.trim() && !to ? 'Like 1.2.0 or 1.2.0-nightly.34' : undefined}
								bind:value={() => version, (typed) => aimAt({ version: typed })}
							/>
						{/if}
						<Input
							label="Title"
							id="{id}-title"
							bind:value={title}
							maxlength={MAX_ANNOUNCEMENT_TITLE}
							spellcheck="true"
							error={typedTitle.length > MAX_ANNOUNCEMENT_TITLE
								? `At most ${MAX_ANNOUNCEMENT_TITLE} letters; this one has ${typedTitle.length}`
								: undefined}
						/>
						<div class="long">
							<Editor label="Text" bind:html send={api.sendImage} aria-describedby="{id}-hint" />
							<p id="{id}-hint">
								{#if wrong}
									<span class="bad" role="status">This can't be shown: {wrong}.</span>
								{:else if cut}
									<span class="bad" role="status">
										Older versions of the Android app cut off the end.
									</span>
								{:else if to && others}
									<span>Not for {others}: they have their own.</span>
								{:else if to === 'everyone'}
									<span>In both languages if it matters: everyone sees the same text.</span>
								{:else if to}
									<span>While this is shown, they don't see the one for everyone.</span>
								{/if}
								<span class={['figures', { bad: letters > MAX_ANNOUNCEMENT }]}>
									{letters} of {MAX_ANNOUNCEMENT}
								</span>
							</p>
						</div>
						<div class="actions">
							{#if theirs?.picked}
								<p>An experiment or a rollout picks what they see, so change it in Firebase.</p>
							{:else if shown && to}
								<Split
									text="Change the text…"
									disabled={!ready || !changed}
									onclick={() => to && ask('correct', to)}
									label="More ways to send it"
									more={[
										{
											text: 'Show it again…',
											about: 'Also to those who already pressed OK',
											disabled: !ready,
											onclick: () => to && ask('again', to)
										}
									]}
								/>
							{:else}
								<Button variant="primary" disabled={!ready} onclick={() => to && ask('show', to)}>
									Show it to {to ? whom(to) : 'one version'}…
								</Button>
							{/if}
						</div>
					</div>
					<div class="views">{@render views()}</div>
					{@render device(typedTitle, html, message)}
				</div>
			{:else if looked}
				<div class={['write', 'alone', { web: seen === 'web' }]}>
					<div class="views">{@render views()}</div>
					{@render device(looked.title, looked.html, looked.message)}
				</div>
			{/if}
		{/snippet}
	</Found>

	{#if past.length > 0}
		<section>
			<h2 class="lately">Lately</h2>
			<ul role="list" class="past m-rows">
				{#each past as deed, i (i)}
					<li>
						<span><b>{nameIn(profiles, deed.by)}</b> {sentence(deed, profiles)}</span>
						<span class="figures">{when(deed.atMs)}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</Detail>

<Confirm bind:open={asking} title={words?.title ?? ''} action={words?.action ?? ''} onconfirm={go}>
	<p class="ask">{words?.text}</p>
	{#if asked !== 'end' && asked !== 'free'}
		<blockquote>
			<b>{typedTitle}</b>
			<p>{message}</p>
		</blockquote>
	{/if}
</Confirm>

{#snippet preview()}
	{@const lots = { announced: DEMO_AIMED }}
	{#each [[demoApi(), true], [demoApi(undefined, lots), true], [demoApi( undefined, { ...lots, raced: true } ), false], [demoApi('closed'), true]] as const as [one, edits], i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self
				api={one}
				source={insightsFrom(one).announced}
				editable={edits}
				deeds={() => Promise.resolve(i === 0 ? demoDeeds() : [])}
				profiles={demoCrowd().profiles}
			/>
		</div>
	{/each}
{/snippet}

<style>
	h2 {
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	.lately {
		margin: 8px 0 10px 4px;
		font: var(--type-title-s);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	a {
		padding: 8px 4px;
		color: var(--text);
		font: var(--type-ui);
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

	.now li {
		display: grid;
		grid-template-columns: 40px minmax(0, 1fr) auto;
		align-items: center;
		gap: 16px;
		min-block-size: 64px;
		padding: 12px 16px;
	}

	.now li {
		--shape: var(--surface-hover);
		--ink: var(--text-muted);
	}

	.now .live {
		--shape: var(--container);
		--ink: var(--on-container);
	}

	.now p {
		overflow-wrap: anywhere;
	}

	.what {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}

	code {
		font: var(--type-meta);
		font-family: var(--font-mono, monospace);
	}

	.note {
		padding: 8px 16px 0 72px;
		font: var(--type-meta);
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
		--tall: var(--phone);
		display: grid;
		grid-template: 'for views' auto 'form device' auto / minmax(0, 1fr) auto;
		gap: 12px 20px;
	}

	/* A laptop needs more room than the rest of the page has. */
	.web {
		--room: calc(100vw - 64px);
		--laptop: clamp(640px, min(var(--room) - 480px, (100dvh - 300px) * 330 / 204), 960px);
		--tall: max(460px, var(--laptop) * 204 / 330);
		--wide: min(var(--room), var(--laptop) + 565px);
		inline-size: var(--wide);
		margin-inline-start: calc((100% - var(--wide)) / 2);
	}

	.alone {
		--laptop: min(920px, 100vw - 64px);
		grid-template: 'views' auto 'device' auto / auto;
		justify-content: center;
		inline-size: auto;
		margin-inline-start: 0;
	}

	.for {
		grid-area: for;
	}

	.views {
		grid-area: views;
	}

	.write > :global(:is(.phone, .laptop)) {
		grid-area: device;
		align-self: center;
	}

	.form {
		display: flex;
		grid-area: form;
		flex-direction: column;
		gap: 16px;
		/* The phone or laptop says how tall it is, and a long text scrolls. */
		block-size: var(--tall);
		padding: 20px;
	}

	.long {
		display: grid;
		flex: 1;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 4px;
		min-block-size: 0;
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

	.past li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 20px;
		padding: 11px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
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

	/* The laptop comes first, so that the switch above it stays where it was. */
	@media (max-width: 1200px) {
		.web {
			--laptop: min(920px, 100vw - 64px);
			--tall: var(--phone);
			--wide: 100%;
		}

		.web:not(.alone) {
			grid-template: 'views' auto 'device' auto 'for' auto 'form' auto / minmax(0, 1fr);
		}
	}

	@media (max-width: 760px) {
		.write,
		.web:not(.alone) {
			/* As wide as the window at most. */
			--phone: min(700px, (100vw - 46px) * 162.8 / 77.6);
			--laptop: calc(100vw - 46px);
			grid-template: 'for' auto 'form' auto 'views' auto 'device' auto / minmax(0, 1fr);
		}

		.alone {
			--laptop: calc(100vw - 46px);
			grid-template: 'views' auto 'device' auto / minmax(0, 1fr);
		}

		.form {
			block-size: max(560px, 80dvh);
		}

		.write > :global(:is(.phone, .laptop)) {
			justify-self: center;
		}
	}

	@media (max-width: 600px) {
		.now li {
			grid-template-columns: 40px minmax(0, 1fr);
		}

		.now .actions {
			grid-column: 2;
		}

		.now .actions:not(:has(*)) {
			display: none;
		}
	}
</style>
