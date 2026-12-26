<script lang="ts">
	import { resolve } from '$app/paths';
	import { EVENTS, JOURNEYS, VITALS } from '@mybicocca/telemetry';

	interface AdminSection {
		title: string;
		description: string;
		stat: string;
		href?: '/lab';
	}

	const sections: readonly AdminSection[] = [
		{
			title: 'Indoor navigation Lab',
			description: 'Floor plans, beacons, checkpoints and recordings of the mapped buildings.',
			stat: 'Shared live with the Lab phones',
			href: '/lab'
		},
		{
			title: 'Telemetry & Metrics',
			description: 'Journey timings, web vitals, and error rates ingested by the Cloudflare relay.',
			stat: `${JOURNEYS.length} journeys · ${EVENTS.length} events · ${VITALS.length} vitals`
		},
		{
			title: 'Announcements & Remote Config',
			description: 'Targeted banners, maintenance notices, and feature flags across clients.',
			stat: 'Ready for relay API integration'
		},
		{
			title: 'Service Health',
			description: 'Live status of ESSE3, Moodle, EasyStaff, Affluences, and Mensa integrations.',
			stat: '5 upstream services'
		}
	];
</script>

<main class="admin-shell">
	<header class="admin-header">
		<p class="eyebrow">MyBicocca Operations</p>
		<h1>Admin Console</h1>
		<p class="subtitle">
			Shared telemetry catalog and operational tools for the MyBicocca platform.
		</p>
	</header>

	<section class="grid" aria-label="Admin modules">
		{#each sections as section (section.title)}
			<article class="card">
				<h2>
					{#if section.href}<a href={resolve(section.href)}>{section.title}</a>
					{:else}{section.title}{/if}
				</h2>
				<p>{section.description}</p>
				<p class="stat">{section.stat}</p>
			</article>
		{/each}
	</section>
</main>

<style>
	.admin-shell {
		max-width: 960px;
		margin: 0 auto;
		padding: 3rem 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 2rem;
	}

	.admin-header {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.eyebrow {
		font-size: 0.85rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		opacity: 0.7;
	}

	.subtitle {
		max-width: 60ch;
		opacity: 0.8;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 1rem;
	}

	.card {
		padding: 1.25rem;
		border-radius: 1rem;
		border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.stat {
		margin-top: auto;
		padding-top: 0.5rem;
		font-size: 0.85rem;
		font-weight: 600;
		opacity: 0.75;
	}
</style>
