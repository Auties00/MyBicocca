<script lang="ts" module>
	export { preview };

	import { SAMPLES } from './samples.ts';

	const sample = $state({ html: SAMPLES[2][1] });
</script>

<script lang="ts">
	import { readHtml, readText, writeHtml } from '@mybicocca/lab-server/html';
	import type { AnnouncementImage } from '@mybicocca/lab-server/protocol';
	import { tick } from 'svelte';
	import IconBold from '~icons/material-symbols/format-bold';
	import IconItalic from '~icons/material-symbols/format-italic';
	import IconBullets from '~icons/material-symbols/format-list-bulleted';
	import IconNumbers from '~icons/material-symbols/format-list-numbered';
	import IconUnderline from '~icons/material-symbols/format-underlined';
	import IconImage from '~icons/material-symbols/image-outline';
	import IconLink from '~icons/material-symbols/link';
	import IconHeading from '~icons/material-symbols/title';
	import Button from '#lib/ui/Button.svelte';
	import Self from './Editor.svelte';
	import ImageDialog, { type Picked } from './ImageDialog.svelte';
	import LinkDialog from './LinkDialog.svelte';
	import { inEditor } from './picture.ts';

	interface Props {
		label: string;
		/** Always written by the shared format, whatever the browser makes of it here. */
		html: string;
		send: (image: Blob) => Promise<AnnouncementImage>;
		'aria-describedby'?: string;
	}

	let { label, html = $bindable(), send, 'aria-describedby': describedby }: Props = $props();

	const id = $props.id();
	let element = $state<HTMLElement>();
	let files = $state<HTMLInputElement>();
	let blank = $state(true);
	let on = $state.raw<Record<string, boolean>>({});
	/** What was made of the text here. Only another one has to be put into the page. */
	let own: string | undefined;
	/** Where the cursor was before a dialog took it. */
	let cursor: Range | null = null;
	let linking = $state(false);
	let link = $state('');
	let picturing = $state(false);
	let picture = $state.raw<Picked | null>(null);
	let picked: HTMLImageElement | null = null;

	$effect(() => {
		if (!element || html === own) return;
		own = html;
		// eslint-disable-next-line svelte/no-dom-manipulating -- Svelte never draws anything in it
		element.innerHTML = html;
		cursor = null;
		look();
	});

	function look(): void {
		if (!element) return;
		blank = !element.textContent && !element.querySelector('img, li, h3');
		if (!blank || element.querySelector('p')) return;
		// Browsers don't put a first line in a paragraph by themselves.
		const p = document.createElement('p');
		p.append(document.createElement('br'));
		// eslint-disable-next-line svelte/no-dom-manipulating -- as above
		element.replaceChildren(p);
		if (document.activeElement === element) getSelection()?.collapse(p, 0);
	}

	function sync(): void {
		if (!element) return;
		own = html = writeHtml(readHtml(element.innerHTML, inEditor));
		look();
		tell();
	}

	const closest = (tag: string): HTMLElement | null => {
		const node = getSelection()?.anchorNode;
		const from = node instanceof Element ? node : node?.parentElement;
		const found = from?.closest<HTMLElement>(tag) ?? null;
		return found && element?.contains(found) ? found : null;
	};

	/** Which buttons are on for the text at the cursor. */
	function tell(): void {
		if (!element?.contains(getSelection()?.anchorNode ?? null)) return;
		on = {
			bold: document.queryCommandState('bold'),
			italic: document.queryCommandState('italic'),
			underline: document.queryCommandState('underline') && !closest('a'),
			insertUnorderedList: !!closest('ul'),
			insertOrderedList: !!closest('ol'),
			heading: !!closest('h3'),
			link: !!closest('a')
		};
	}

	/* Deprecated, but still the only way that browsers edit formatted text and can undo it. */
	function run(command: string, value?: string): void {
		element?.focus();
		document.execCommand('defaultParagraphSeparator', false, 'p');
		document.execCommand(command, false, value);
		sync();
	}

	function remember(): void {
		const selection = getSelection();
		const there = selection?.rangeCount ? selection.getRangeAt(0) : null;
		cursor = there && element?.contains(there.commonAncestorContainer) ? there.cloneRange() : null;
	}

	function restore(): void {
		element?.focus();
		const selection = getSelection();
		if (!element || !selection) return;
		if (!cursor) selection.selectAllChildren(element);
		else {
			selection.removeAllRanges();
			selection.addRange(cursor);
		}
		if (!cursor) selection.collapseToEnd();
	}

	function askLink(): void {
		remember();
		link = closest('a')?.getAttribute('href') ?? '';
		linking = true;
	}

	/** The whole of a link that the cursor is in. */
	function selectLink(): void {
		restore();
		const whole = closest('a');
		if (whole) getSelection()?.selectAllChildren(whole);
	}

	async function putLink(href: string): Promise<void> {
		// Nothing can have the cursor until the dialog is gone.
		await tick();
		selectLink();
		if (!getSelection()?.isCollapsed) return run('createLink', href);
		const a = document.createElement('a');
		a.href = href;
		a.textContent = href.replace(/^(?:https?:\/\/|mailto:)|\/$/g, '');
		run('insertHTML', a.outerHTML);
	}

	function askImage(image: Picked, from: HTMLImageElement | null = null): void {
		remember();
		[picture, picked, picturing] = [image, from, true];
	}

	async function dropLink(): Promise<void> {
		await tick();
		selectLink();
		run('unlink');
	}

	async function putImage(alt: string, kept: AnnouncementImage | null): Promise<void> {
		if (picked) {
			picked.alt = alt;
			return sync();
		}
		if (!kept) return;
		await tick();
		restore();
		run('insertHTML', writeHtml([{ kind: 'img', alt, ...kept }]));
	}

	const imageIn = (data: DataTransfer | null) =>
		[...(data?.files ?? [])].find((file) => file.type.startsWith('image/'));

	function paste(event: ClipboardEvent): void {
		event.preventDefault();
		const data = event.clipboardData;
		const written = data?.getData('text/html');
		const text = data?.getData('text/plain');
		const file = imageIn(data);
		if (file && !text) return askImage(file);
		const blocks = written ? readHtml(written, inEditor) : readText(text ?? '');
		if (blocks.length === 0) return;
		const all = writeHtml(blocks);
		// Part of a line goes on in the line it is put in.
		const inside = blocks.length === 1 && blocks[0].kind === 'p';
		run('insertHTML', inside ? all.slice('<p>'.length, -'</p>'.length) : all);
	}

	function drop(event: DragEvent): void {
		const file = imageIn(event.dataTransfer);
		if (!event.dataTransfer?.files.length) return;
		event.preventDefault();
		if (file) askImage(file);
	}

	function keydown(event: KeyboardEvent): void {
		if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
		event.preventDefault();
		askLink();
	}

	const TOOLS = [
		[
			{ command: 'bold', label: 'Bold', icon: IconBold, keys: 'Ctrl+B' },
			{ command: 'italic', label: 'Italic', icon: IconItalic, keys: 'Ctrl+I' },
			{ command: 'underline', label: 'Underline', icon: IconUnderline, keys: 'Ctrl+U' }
		],
		[
			{ command: 'heading', label: 'Heading', icon: IconHeading },
			{ command: 'insertUnorderedList', label: 'List', icon: IconBullets },
			{ command: 'insertOrderedList', label: 'List with numbers', icon: IconNumbers }
		],
		[
			{ command: 'link', label: 'Link', icon: IconLink, keys: 'Ctrl+K' },
			{ command: 'image', label: 'Image', icon: IconImage }
		]
	];

	function use(command: string): void {
		if (command === 'link') askLink();
		else if (command === 'image') files?.click();
		else if (command === 'heading') run('formatBlock', closest('h3') ? 'p' : 'h3');
		else run(command);
	}
</script>

<svelte:document onselectionchange={tell} />

<div class="editor">
	<span class="label" id="{id}-label">{label}</span>
	<div class="box">
		<div class="tools" role="toolbar" aria-label="Formatting" aria-controls="{id}-text">
			{#each TOOLS as group, i (i)}
				<div role="group">
					{#each group as { command, label, icon, keys } (command)}
						<!-- The text keeps the cursor. -->
						<Button
							variant="quiet"
							{icon}
							{label}
							{keys}
							pressed={command === 'image' ? undefined : !!on[command]}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => use(command)}
						/>
					{/each}
				</div>
			{/each}
		</div>
		<div
			bind:this={element}
			id="{id}-text"
			class={['text', { blank }]}
			contenteditable="true"
			role="textbox"
			tabindex="0"
			aria-multiline="true"
			aria-labelledby="{id}-label"
			aria-describedby={describedby}
			spellcheck="true"
			onfocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
			oninput={sync}
			onpaste={paste}
			ondrop={drop}
			onkeydown={keydown}
			onclick={({ target }) => {
				if (target instanceof HTMLImageElement) askImage(target, target);
			}}
		></div>
	</div>
	<input
		bind:this={files}
		class="sr-only"
		type="file"
		accept="image/*"
		tabindex="-1"
		aria-hidden="true"
		onclick={(e) => (e.currentTarget.value = '')}
		onchange={(e) => {
			const file = e.currentTarget.files?.[0];
			if (file) askImage(file);
		}}
	/>
</div>

<LinkDialog bind:open={linking} href={link} onlink={putLink} onremove={dropLink} />
<ImageDialog
	bind:open={picturing}
	image={picture}
	{send}
	ondone={putImage}
	onremove={() => {
		picked?.remove();
		sync();
	}}
/>

{#snippet preview()}
	<div style="display: grid; block-size: 420px; max-inline-size: 520px">
		<Self
			label="Text"
			bind:html={sample.html}
			send={(image) =>
				Promise.resolve({ src: URL.createObjectURL(image), width: 300, height: 200 })}
		/>
	</div>
{/snippet}

<style>
	.editor {
		position: relative;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: 4px;
		min-block-size: 0;
	}

	.label {
		padding-inline: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.box {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		min-block-size: 0;
		border: 1px solid var(--border-strong);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		overflow: clip;
	}

	.box:has(.text:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 13px;
		padding: 4px;
		border-block-end: 1px solid var(--border);
	}

	.tools > div {
		position: relative;
		display: flex;
		gap: 2px;
	}

	.tools > div + div::before {
		position: absolute;
		inset-block: 8px;
		inset-inline-start: -7px;
		inline-size: 1px;
		background: var(--border);
		content: '';
	}

	.text {
		min-block-size: 0;
		padding: 12px;
		color: var(--text);
		font: var(--type-ui);
		outline: none;
		overflow: hidden auto;
		overflow-wrap: anywhere;
	}

	.blank::before {
		float: inline-start;
		block-size: 0;
		color: var(--text-muted);
		content: 'What people should know';
		pointer-events: none;
	}

	.text :global(:where(p, h3, ul, ol, img, div)) {
		margin: 0;
	}

	.text :global(:where(p, h3, ul, ol, img, div) + *) {
		margin-block-start: 10px;
	}

	.text :global(h3) {
		font: var(--type-title-s);
	}

	.text :global(strong),
	.text :global(b) {
		font-weight: 700;
	}

	.text :global(:is(ul, ol)) {
		padding-inline-start: 24px;
	}

	.text :global(li + li) {
		margin-block-start: 2px;
	}

	.text :global(a) {
		color: var(--accent-text);
		text-underline-offset: 3px;
	}

	.text :global(img) {
		display: block;
		margin-block: 10px;
		max-inline-size: min(100%, 260px);
		block-size: auto;
		max-block-size: 220px;
		border-radius: var(--r-xs);
		cursor: pointer;
	}

	@media (hover: hover) {
		.text :global(img:hover) {
			outline: 2px solid var(--focus);
			outline-offset: 2px;
		}
	}

	@media (pointer: coarse) {
		.text {
			font-size: 1rem;
		}
	}
</style>
