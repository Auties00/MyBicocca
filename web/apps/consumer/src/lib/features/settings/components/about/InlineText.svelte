<script lang="ts">
	import { parseInline, type InlineSegment } from '../../releases/notes.ts';

	interface Props {
		/** One line of a release note's inline Markdown. */
		text: string;
	}

	let { text }: Props = $props();

	const segments = $derived(parseInline(text));

	const styles = (segment: InlineSegment) => ({
		bold: segment.bold,
		emphasis: segment.italic,
		strike: segment.strike,
		underline: segment.underline
	});
</script>

<!-- Words of another language than the notes' (a career's Italian name) carry it: `lang`. -->
{#each segments as segment, index (index)}
	{#if segment.br}<br />{:else if segment.href}<a
			class={['link', styles(segment)]}
			lang={segment.lang}
			href={segment.href}
			rel="external noopener noreferrer"
			target="_blank">{segment.text}</a
		>{:else if segment.code}<code class={styles(segment)} lang={segment.lang}>{segment.text}</code
		>{:else}<span class={styles(segment)} lang={segment.lang}>{segment.text}</span>{/if}
{/each}

<style>
	.emphasis {
		font-weight: 550;
	}

	.bold {
		font-weight: 650;
	}

	.strike {
		text-decoration: line-through;
	}

	.underline {
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.strike.underline {
		text-decoration: underline line-through;
	}

	code {
		padding: 0.1em 0.35em;
		border-radius: var(--r-2xs);
		background: var(--surface-sunken);
		font-family: ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace;
		font-size: max(0.6875rem, 0.85em);
		overflow-wrap: anywhere;
	}

	.link {
		color: var(--accent-text);
		font-weight: 550;
		text-decoration: underline;
		text-decoration-color: color-mix(in oklch, currentColor 35%, transparent);
		text-underline-offset: 0.18em;
	}

	@media (hover: hover) {
		.link:hover {
			text-decoration-color: currentColor;
		}
	}
</style>
