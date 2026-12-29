<script lang="ts">
	import IconHardDrives from '~icons/ph/hard-drives';
	import IconArrowsLeftRight from '~icons/ph/arrows-left-right';
	import IconGlobe from '~icons/ph/globe-hemisphere-west';
	import IconPulse from '~icons/ph/pulse';
	import IconSignOut from '~icons/ph/sign-out';
	import IconChatCircle from '~icons/ph/chat-circle-text';
	import { m } from '#lib/paraglide/messages.js';
	import { usageData } from '#lib/telemetry/index.ts';
	import IconChip from '#lib/ui/IconChip.svelte';
	import type { Icon } from '#lib/ui/types.ts';
	import { REPOSITORY_URL } from '../../releases/releases.ts';
	import SectionPage from '../SectionPage.svelte';

	interface Topic {
		id: string;
		icon: Icon;
		title: () => string;
		/** Read when shown: a paragraph that names a feature appears only while it is offered. */
		paragraphs: () => readonly string[];
	}

	/** What the code does with data, topic by topic; each claim can be checked in the source. */
	const topics: readonly Topic[] = [
		{
			id: 'device',
			icon: IconHardDrives,
			title: m.settings_privacy_device_title,
			paragraphs: () => [m.settings_privacy_device_body(), m.settings_privacy_device_password()]
		},
		{
			id: 'requests',
			icon: IconArrowsLeftRight,
			title: m.settings_privacy_requests_title,
			paragraphs: () => [m.settings_privacy_requests_body(), m.settings_privacy_requests_relay()]
		},
		{
			id: 'others',
			icon: IconGlobe,
			title: m.settings_privacy_others_title,
			paragraphs: () => [m.settings_privacy_others_body(), m.settings_privacy_others_local()]
		},
		{
			id: 'diagnostics',
			icon: IconPulse,
			title: m.settings_privacy_diagnostics_title,
			paragraphs: () => [
				m.settings_privacy_diagnostics_body(),
				m.settings_privacy_diagnostics_usage(),
				usageData.enabled
					? m.settings_privacy_diagnostics_on()
					: m.settings_privacy_diagnostics_off()
			]
		},
		{
			id: 'control',
			icon: IconSignOut,
			title: m.settings_privacy_control_title,
			paragraphs: () => [m.settings_privacy_control_body(), m.settings_privacy_control_lock()]
		}
	];
</script>

<SectionPage
	title={m.settings_privacy_title()}
	subtitle={m.settings_privacy_page_subtitle()}
	width="dashboard"
>
	<div class="topics">
		{#each topics as topic (topic.id)}
			<section class="topic" aria-labelledby="privacy-{topic.id}">
				<IconChip icon={topic.icon} tone="accent" />
				<div class="text">
					<h2 class="title" id="privacy-{topic.id}">{topic.title()}</h2>
					{#each topic.paragraphs() as paragraph, index (index)}<p>{paragraph}</p>{/each}
				</div>
			</section>
		{/each}
	</div>

	<aside class="questions">
		<IconChatCircle aria-hidden="true" />
		<p>
			{m.settings_privacy_questions()}
			<a href="{REPOSITORY_URL}/issues" rel="external noopener noreferrer" target="_blank">
				{m.settings_privacy_questions_link()}
			</a>
		</p>
	</aside>
</SectionPage>

<style>
	/*
	 * A card per topic: paragraphs read better apart than as rows of one list. Two columns where
	 * there is room.
	 */
	.topics {
		container: topics / inline-size;
		display: grid;
		gap: var(--sp-3);
	}

	.topic {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-content: start;
		gap: 16px;
		padding: 18px 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	@container topics (width >= 760px) {
		.topics {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		/* An odd one out at the end takes the whole row. */
		.topic:last-child:nth-child(odd) {
			grid-column: 1 / -1;
		}
	}

	.text {
		display: grid;
		gap: 6px;
		color: var(--text-muted);
		text-wrap: pretty;
	}

	.title {
		color: var(--text);
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.questions {
		display: flex;
		gap: 12px;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.questions :global(svg) {
		flex-shrink: 0;
		inline-size: var(--icon);
		block-size: var(--icon);
	}

	.questions a {
		color: var(--accent-text);
		font-weight: 600;
	}

	/* On a zoomed page the words go under the icon. */
	@media (width < 280px) {
		.topic {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
