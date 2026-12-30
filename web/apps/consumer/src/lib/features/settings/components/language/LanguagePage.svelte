<script lang="ts">
	import IconGithubLogo from '~icons/ph/github-logo';
	import { formatDate } from '#lib/format/dates.ts';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Locale } from '#lib/paraglide/runtime.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { haptics } from '#lib/ui/haptics.svelte.ts';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import {
		language,
		languageName,
		systemLocale,
		untranslatedSystemLanguage,
		type LanguageChoice
	} from '../../language.svelte.ts';
	import { REPOSITORY_URL } from '../../releases/releases.ts';
	import Knob from '../Knob.svelte';
	import SectionPage from '../SectionPage.svelte';
	import Flag from './Flag.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';

	interface Option {
		value: LanguageChoice;
		label: string;
		description: string;
		lang?: string;
	}

	const untranslated = untranslatedSystemLanguage();

	const today = new Date();

	/** What the language changes besides the words: dates and decimals, as the app formats them. */
	function sample(locale: Locale): string {
		return `${formatDate(today, 'medium', locale)} · ${formatNumber(27.45, {}, locale)}`;
	}

	const options: readonly Option[] = [
		{
			value: 'system',
			label: m.settings_language_system(),
			description: languageName(systemLocale())
		},
		{ value: 'it', label: 'Italiano', description: sample('it'), lang: 'it' },
		{ value: 'en', label: 'English', description: sample('en'), lang: 'en' }
	];

	/** The choice being applied: the app reloads in its language once the flag has waved. */
	let pending = $state<LanguageChoice>();
	let timer: ReturnType<typeof setTimeout> | undefined;

	const current = $derived(pending ?? language.choice);

	function select(choice: LanguageChoice) {
		haptics.tap();
		pending = choice;
		clearTimeout(timer);
		timer = setTimeout(() => language.set(choice), reducedMotion.current ? 0 : 600);
	}
</script>

<SectionPage title={m.settings_language_title()}>
	<fieldset class="choices">
		<legend class="sr-only">{m.settings_language_legend()}</legend>
		<ListGroup>
			{#each options as option (option.value)}
				{@const checked = current === option.value}
				<ListRow
					title={option.label}
					titleLang={option.lang}
					description={option.description}
					descriptionLang={option.lang}
					translate={option.lang ? 'no' : undefined}
				>
					{#snippet leading()}
						<Flag kind={option.value} waving={pending === option.value} />
					{/snippet}
					{#snippet control()}
						<input
							class="over-label"
							type="radio"
							name="language"
							value={option.value}
							{checked}
							onchange={() => select(option.value)}
						/>
						<Knob {checked} />
					{/snippet}
				</ListRow>
			{/each}
			{#snippet note()}
				<p role="status">
					{pending === undefined || pending === language.choice
						? m.settings_language_note()
						: m.settings_language_switching()}
				</p>
			{/snippet}
		</ListGroup>
	</fieldset>

	{#if untranslated}
		<Banner
			tone="neutral"
			icon={IconGithubLogo}
			title={m.settings_language_help_translate({ language: languageName(untranslated) })}
			message={m.settings_language_help_translate_body()}
		>
			{#snippet actions()}
				<Button variant="ghost" href={REPOSITORY_URL}>{m.settings_language_contribute()}</Button>
			{/snippet}
		</Banner>
	{/if}
</SectionPage>

<style>
	.choices {
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	/* The row is pressed, its radio's mark shows where the keyboard is. */
	input:focus-visible + :global(.knob) {
		border-radius: 50%;
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
