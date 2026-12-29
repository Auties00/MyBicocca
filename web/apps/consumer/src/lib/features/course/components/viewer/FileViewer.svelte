<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCircleHalf from '~icons/ph/circle-half';
	import IconDownloadSimple from '~icons/ph/download-simple';
	import IconFileDashed from '~icons/ph/file-dashed-duotone';
	import IconMagnifyingGlassMinus from '~icons/ph/magnifying-glass-minus';
	import IconMagnifyingGlassPlus from '~icons/ph/magnifying-glass-plus';
	import IconMoon from '~icons/ph/moon';
	import IconShareNetwork from '~icons/ph/share-network';
	import IconSun from '~icons/ph/sun';
	import IconTextAlignLeft from '~icons/ph/text-align-left';
	import IconArrowsIn from '~icons/ph/arrows-in-simple';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconArrowsOut from '~icons/ph/arrows-out-simple';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { formatBytes } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { compact } from '#lib/ui/media.ts';
	import Immersive from '#lib/ui/Immersive.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Spinner from '#lib/ui/Spinner.svelte';
	import { filterStrip } from '#lib/ui/stickyStrip.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { Icon } from '#lib/ui/types.ts';
	import { displayName, findModule, moduleFiles, moduleTarget } from '../../content.ts';
	import { getCourse } from '../../course.svelte.ts';
	import { theme as appTheme } from '#lib/ui/theme.svelte.ts';
	import { FileOpener, fileMime, setFileOpener } from '../../file/opener.svelte.ts';
	import { openPdfInTab } from '../../file/pdf.ts';
	import { canShareFile, openInTab, saveFile, shareFile } from '../../file/save.ts';
	import { extractZipEntry, readZip, type ZipEntry } from '../../file/zip.ts';
	import { classifyFile, mimeFor, type FileKind } from '../../files.ts';
	import { attachmentHref, coursePath, moduleFileHref } from '../../links.ts';
	import { fileQuery } from '../../queries.ts';
	import type { ViewerRequest } from '../../viewer.ts';
	import FileDialogs from '../FileDialogs.svelte';
	import { kindLabel } from '../content/moduleMeta.ts';
	import HtmlView, { type PageTheme } from './HtmlView.svelte';
	import ImageView from './ImageView.svelte';
	import MediaView from './MediaView.svelte';
	import NoPreview from './NoPreview.svelte';
	import PdfView from './PdfView.svelte';
	import TextView from './TextView.svelte';
	import ZipView from './ZipView.svelte';

	interface Props {
		request: ViewerRequest | null;
	}

	let { request }: Props = $props();

	const course = getCourse();
	setFileOpener(new FileOpener(() => session.current));

	const located = $derived.by(() => {
		if (request === null) return { status: 'missing' } as const;
		if (request.by === 'address') {
			return { status: 'found', file: request.file, title: request.file.name } as const;
		}
		const outline = course.outline;
		if (outline === undefined) {
			return course.contents.status === 'error'
				? ({ status: 'failed' } as const)
				: ({ status: 'loading' } as const);
		}
		const found = findModule(outline, request.cmId);
		if (found === undefined) return { status: 'missing' } as const;
		const target = moduleTarget(found.module, course.language);
		const files =
			target.kind === 'file'
				? [target.file]
				: target.kind === 'folder'
					? target.files
					: moduleFiles(found.module, course.language);
		const file =
			files.find((item) => item.name === request.name && item.folder === request.folder) ??
			files.find((item) => item.name === request.name);
		if (file === undefined) return { status: 'missing' } as const;
		const page = target.kind === 'file' && target.file.mime === 'text/html';
		return {
			status: 'found',
			file,
			title: page ? displayName(found.module.name, course.language) : file.name
		} as const;
	});

	const file = $derived(located.status === 'found' ? located.file : undefined);
	const bytes = query(() => {
		const scope = session.current;
		return scope && file && fileQuery(scope, file);
	});
	const kind = $derived(file && classifyFile(file.name, file.mime));
	const gate = new LoadingGate(
		() =>
			located.status === 'loading' ||
			(file !== undefined && bytes.data === undefined && bytes.status === 'pending')
	);

	/* An archive's entry opens here too, extracted in memory. */
	const archive = $derived.by((): ZipEntry[] | 'unreadable' | undefined => {
		if (kind?.type !== 'zip' || bytes.data === undefined) return undefined;
		try {
			const entries = readZip(bytes.data);
			return entries.length > 0 ? entries : 'unreadable';
		} catch {
			return 'unreadable';
		}
	});
	const entry = $derived(
		Array.isArray(archive) && request?.entry
			? archive.find((item) => item.path === request.entry)
			: undefined
	);
	let extracted = $state<{ path: string; bytes: Uint8Array } | { path: string; failed: true }>();

	$effect(() => {
		const data = bytes.data;
		const wanted = entry;
		if (data === undefined || wanted === undefined || extracted?.path === wanted.path) return;
		let live = true;
		extractZipEntry(data, wanted).then(
			(content) => live && (extracted = { path: wanted.path, bytes: content }),
			() => live && (extracted = { path: wanted.path, failed: true })
		);
		return () => {
			live = false;
		};
	});

	/** What the stage shows: the file, or the archive entry the address names. */
	const shown = $derived.by(() => {
		if (file === undefined || bytes.data === undefined || kind === undefined) return undefined;
		if (entry === undefined) {
			return {
				name: file.name,
				kind,
				mime: fileMime(file, kind),
				bytes: bytes.data,
				size: bytes.data.length
			};
		}
		if (extracted?.path !== entry.path || 'failed' in extracted) return undefined;
		const entryKind = classifyFile(entry.name, null);
		return {
			name: entry.name,
			kind: entryKind,
			mime: mimeFor(entryKind, entry.name),
			bytes: extracted.bytes,
			size: entry.size
		};
	});
	const entryFailed = $derived(
		entry !== undefined && extracted?.path === entry.path && 'failed' in extracted
	);

	const missing = $derived(
		located.status === 'missing' ||
			archive === 'unreadable' ||
			(!!request?.entry && Array.isArray(archive) && entry === undefined)
	);
	const listing = $derived(Array.isArray(archive) && entry === undefined);

	/**
	 * What scrolls nothing itself: a message, a sound, a file without a preview. In a window too low
	 * for it the whole viewer scrolls, its bar too, or the button at its end could not be reached.
	 */
	const plain = $derived(
		missing ||
			located.status === 'failed' ||
			bytes.status === 'error' ||
			shown === undefined ||
			(!listing && ['audio', 'office', 'unknown'].includes(shown.kind.type))
	);
	/** What needs a height to scroll in, or to fit: the rest is as long as the file. */
	const framed = $derived(
		!plain && !listing && ['pdf', 'html', 'video'].includes(shown?.kind.type ?? '')
	);

	/*
	 * What the bar's tools are for: the file shown, or the one still coming, as its name tells. Theirs
	 * is the room beside the title from the start: come later, they wrap it in large text and push the
	 * page down. It stays theirs under a failure too, or its message would move the page as it comes.
	 */
	const tooled = $derived.by(() => {
		if (shown) return { ...shown, coming: false };
		if (request === null) return undefined;
		const own = file?.name ?? (request.by === 'module' ? request.name : request.file.name);
		const name = request.entry?.split('/').at(-1) ?? own;
		const type = request.entry ? classifyFile(name, null) : (kind ?? classifyFile(name, null));
		const mime = file && !request.entry ? fileMime(file, type) : mimeFor(type, name);
		return { name, kind: type, mime, coming: true };
	});

	/*
	 * An archive's entry goes by its own name before the archive is read: come with it, the name and
	 * what the entry is push the page down. An entry that is not in there leaves the archive's.
	 */
	const naming = $derived.by(() => {
		if (request === null || !request.entry || missing || (kind && kind.type !== 'zip')) return;
		const name = request.entry.split('/').at(-1) ?? request.entry;
		const of = file?.name ?? (request.by === 'module' ? request.name : request.file.name);
		return { name, kind: classifyFile(name, null), size: entry?.size, of };
	});
	const title = $derived(
		naming?.name ??
			(located.status === 'found' ? located.title : request?.by === 'module' ? request.name : '')
	);
	const subtitle = $derived.by(() => {
		const name = naming?.name ?? file?.name;
		const shownKind = naming?.kind ?? kind;
		const size = naming ? naming.size : (file?.size ?? bytes.data?.length);
		if (name === undefined || shownKind === undefined) return undefined;
		const parts = [kindLabel(shownKind, name), size ? formatBytes(size) : null];
		if (naming) parts.push(m.course_viewer_in_archive({ name: naming.of }));
		return parts.filter((part) => part).join(' · ');
	});

	/* Tools of the kinds that have them; line wrapping and the page theme are remembered on this
	   device. */
	const WRAP_KEY = 'mybicocca:viewer-wrap';
	const THEME_KEY = 'mybicocca:viewer-theme';
	let wrap = $state(read(WRAP_KEY) !== 'false');
	let scale = $state(1);
	let actual = $state(false);
	let theme = $state<PageTheme>(pageTheme(read(THEME_KEY)));
	const themes: Record<PageTheme, { next: PageTheme; icon: Icon; label: () => string }> = {
		system: { next: 'light', icon: IconCircleHalf, label: m.course_viewer_theme_system },
		light: { next: 'dark', icon: IconSun, label: m.course_viewer_theme_light },
		dark: { next: 'system', icon: IconMoon, label: m.course_viewer_theme_dark }
	};
	const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];
	let zoom = $state(ZOOMS.indexOf(1));
	const darkPages = $derived(
		theme === 'dark' || (theme === 'system' && appTheme.resolved === 'dark')
	);

	function pageTheme(value: string | null): PageTheme {
		return value === 'light' || value === 'dark' ? value : 'system';
	}

	function read(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}

	function remember(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			// The choice still holds for this visit.
		}
	}

	function toggleWrap() {
		wrap = !wrap;
		remember(WRAP_KEY, String(wrap));
	}

	function cycleTheme() {
		theme = themes[theme].next;
		remember(THEME_KEY, theme);
	}

	/** Kinds the browser shows in a tab of its own; HTML and SVG would run in this origin there. */
	function opensInTab(target: FileKind, mime: string): boolean {
		if (target.type === 'image') return !mime.includes('svg');
		return (
			target.type === 'pdf' ||
			target.type === 'video' ||
			target.type === 'audio' ||
			target.type === 'text'
		);
	}

	function openTab() {
		if (shown === undefined) return;
		if (shown.kind.type === 'pdf') openPdfInTab(shown.bytes, shown.name);
		else
			openInTab(shown.bytes, shown.kind.type === 'text' ? 'text/plain;charset=utf-8' : shown.mime);
	}

	const shareable = $derived(tooled !== undefined && canShareFile(tooled.name, tooled.mime));

	async function share() {
		if (shown === undefined) return;
		try {
			await shareFile(shown.bytes, shown.name, shown.mime);
		} catch {
			toast.show({ message: m.course_share_failed(), tone: 'danger' });
		}
	}

	/* Closing returns where the viewer was opened from, and an archive's entry to its list; a
	   viewer opened on its own closes to the course's content. */
	let fromApp = false;
	let fromArchive = false;
	afterNavigate(({ from, to, type }) => {
		if (type === 'enter' || from === null) return;
		const inViewer = from.url.pathname.endsWith('/file');
		fromApp ||= !inViewer;
		fromArchive =
			inViewer &&
			type !== 'popstate' &&
			!from.url.searchParams.has('entry') &&
			to?.url.searchParams.has('entry') === true;
	});

	function close() {
		if (fromArchive || fromApp) history.back();
		else void goto(coursePath(course.id, 'content'), { replace: true });
	}

	function keydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		if (document.querySelector('dialog[open]') !== null) return;
		close();
	}

	function entryHref(item: ZipEntry): ResolvedPathname {
		if (request === null || file === undefined) return coursePath(course.id, 'content');
		return request.by === 'module'
			? moduleFileHref(course.id, request.cmId, file, item.path)
			: attachmentHref(course.id, file, item.path);
	}
</script>

<svelte:head>
	<title>{title} · {m.app_name()}</title>
</svelte:head>

<svelte:window onkeydown={keydown} />
<Immersive />

<!-- The bar counts for the room the shell's bars must leave (barRoom.ts), and lets go with them. -->
<div class={['viewer', { plain }]} data-course={course.slot}>
	<header class="bar" {@attach filterStrip}>
		<IconButton icon={IconArrowLeft} label={m.ui_back()} onclick={close} shortcut={['esc']} />
		<div class="titles">
			<h1 class="title">{title}</h1>
			{#if subtitle}<p class="subtitle">{subtitle}</p>{/if}
		</div>
		{#if tooled}
			<div class={['tools', { coming: tooled.coming }]}>
				{#if tooled.kind.type === 'text'}
					<IconButton
						icon={IconMagnifyingGlassMinus}
						label={m.course_viewer_smaller()}
						disabled={scale <= 0.7}
						onclick={() => (scale = Math.max(0.7, scale - 0.15))}
					/>
					<IconButton
						icon={IconMagnifyingGlassPlus}
						label={m.course_viewer_larger()}
						disabled={scale >= 2.2}
						onclick={() => (scale = Math.min(2.2, scale + 0.15))}
					/>
					<IconButton
						icon={IconTextAlignLeft}
						label={wrap ? m.course_viewer_wrap_off() : m.course_viewer_wrap_on()}
						pressed={wrap}
						onclick={toggleWrap}
					/>
				{:else if tooled.kind.type === 'image'}
					<IconButton
						icon={actual ? IconArrowsIn : IconArrowsOut}
						label={actual ? m.course_image_fit() : m.course_image_actual()}
						pressed={actual}
						onclick={() => (actual = !actual)}
					/>
				{:else if tooled.kind.type === 'pdf'}
					<IconButton
						icon={IconMagnifyingGlassMinus}
						label={m.course_pdf_zoom_out()}
						disabled={zoom === 0}
						onclick={() => (zoom = Math.max(0, zoom - 1))}
					/>
					<IconButton
						icon={IconMagnifyingGlassPlus}
						label={m.course_pdf_zoom_in()}
						disabled={zoom === ZOOMS.length - 1}
						onclick={() => (zoom = Math.min(ZOOMS.length - 1, zoom + 1))}
					/>
				{/if}
				{#if tooled.kind.type === 'html' || tooled.kind.type === 'pdf'}
					{@const current = themes[theme]}
					<IconButton
						icon={current.icon}
						label={m.course_viewer_theme({ theme: current.label() })}
						onclick={cycleTheme}
					/>
				{/if}
				{#if shareable}
					<IconButton
						icon={IconShareNetwork}
						label={m.course_share()}
						onclick={() => void share()}
					/>
				{/if}
				{#if opensInTab(tooled.kind, tooled.mime)}
					<IconButton
						icon={IconArrowSquareOut}
						label={m.course_viewer_new_tab()}
						onclick={openTab}
					/>
				{/if}
				<span class="download">
					{#if compact.current}
						<IconButton
							variant="solid"
							icon={IconDownloadSimple}
							label={m.course_download_named({ name: tooled.name })}
							onclick={() => shown && saveFile(shown.bytes, shown.name, shown.mime)}
						/>
					{:else}
						<Button
							variant="solid"
							icon={IconDownloadSimple}
							label={m.course_download_named({ name: tooled.name })}
							onclick={() => shown && saveFile(shown.bytes, shown.name, shown.mime)}
						>
							{m.course_download()}
						</Button>
					{/if}
				</span>
			</div>
		{/if}
	</header>

	<div
		class={['stage', { framed, tooled: tooled?.coming === false }]}
		aria-busy={shown === undefined && !bytes.error}
	>
		{#if missing}
			<div class="center">
				<EmptyState
					icon={IconFileDashed}
					title={archive === 'unreadable'
						? m.course_zip_unreadable()
						: m.course_viewer_missing_title()}
					body={archive === 'unreadable' ? undefined : m.course_viewer_missing_body()}
				>
					{#snippet action()}
						<Button href={coursePath(course.id, 'content')}>{m.course_viewer_to_content()}</Button>
					{/snippet}
				</EmptyState>
			</div>
		{:else if located.status === 'failed' && course.contents.error}
			<div class="center">
				<ErrorState
					message={errorMessage(course.contents.error)}
					onretry={course.contents.refresh}
					retrying={course.contents.refreshing}
				/>
			</div>
		{:else if bytes.status === 'error' && bytes.error}
			<div class="center">
				<ErrorState
					title={m.course_download_failed()}
					message={errorMessage(bytes.error)}
					onretry={bytes.refresh}
					retrying={bytes.refreshing}
				/>
			</div>
		{:else if entryFailed}
			<div class="center">
				<ErrorState message={m.course_zip_unreadable()} />
			</div>
		{:else if shown === undefined}
			<div class="center" role="status">
				{#if gate.visible}
					<Spinner size={40} />
					<p class="loading">
						{m.course_viewer_downloading()}
						{#if file?.size}<span>{formatBytes(file.size)}</span>{/if}
					</p>
				{/if}
			</div>
		{:else if Array.isArray(archive) && entry === undefined}
			<ZipView entries={archive} name={shown.name} hrefOf={entryHref} />
		{:else if shown.kind.type === 'pdf'}
			{@const target = shown}
			{#key target.bytes}
				<PdfView
					bytes={target.bytes}
					name={target.name}
					dark={darkPages}
					zoom={ZOOMS[zoom]}
					ondownload={() => saveFile(target.bytes, target.name, target.mime)}
				/>
			{/key}
		{:else if shown.kind.type === 'image'}
			<ImageView
				bytes={shown.bytes}
				name={shown.name}
				mime={shown.mime}
				{actual}
				ontoggle={() => (actual = !actual)}
			/>
		{:else if shown.kind.type === 'text'}
			<TextView bytes={shown.bytes} name={shown.name} {wrap} {scale} />
		{:else if shown.kind.type === 'html'}
			<HtmlView bytes={shown.bytes} name={shown.name} {theme} />
		{:else if shown.kind.type === 'video' || shown.kind.type === 'audio'}
			<MediaView bytes={shown.bytes} name={shown.name} mime={shown.mime} kind={shown.kind.type} />
		{:else}
			{@const target = shown}
			<NoPreview
				name={target.name}
				kind={target.kind}
				size={target.size}
				office={entry === undefined && file !== undefined ? file : undefined}
				ondownload={() => saveFile(target.bytes, target.name, target.mime)}
			/>
		{/if}
	</div>
</div>

<FileDialogs links={false} />

<style>
	.viewer {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto minmax(0, 1fr);
		block-size: 100dvh;
		background: var(--bg);
	}

	/*
	 * The page scrolls: always for what has no scrolling of its own, and for every file in a window so
	 * low that the bars let go. The bar then goes up with the page, and the file is as long as it is.
	 */
	.viewer.plain,
	:global(html[data-bars-unpinned]) .viewer {
		--view-height: auto;
		--view-chain: auto;
		grid-template-rows: auto 1fr;
		block-size: auto;
		min-block-size: 100dvh;
	}

	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: calc(var(--topbar-h) + var(--safe-top));
		/* The shell keeps the page clear of a turned phone's housing: the bar goes on to the edges. */
		margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));
		padding: var(--safe-top) calc(12px + var(--safe-right)) 0 calc(8px + var(--safe-left));
		background: var(--surface);
		box-shadow: 0 1px 0 var(--hairline);
	}

	.titles {
		flex: 1;
		display: grid;
		min-inline-size: 0;
	}

	.title {
		overflow: hidden;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.subtitle {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tools {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	/* Only their room: nothing to do with a file that is not there yet. */
	.coming {
		visibility: hidden;
	}

	.download {
		margin-inline-start: 6px;
	}

	.stage {
		position: relative;
		min-block-size: 0;
		overflow: hidden;
	}

	.plain .stage,
	:global(html[data-bars-unpinned]) .stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-block-size: auto;
		overflow: visible;
	}

	:global(html[data-bars-unpinned]) .stage {
		--view-image: calc(100dvh - 2 * var(--sp-4));
	}

	/*
	 * What scrolls inside takes the window but a strip to scroll the page from, as the map does; never
	 * more than a finger needs, or in text three times as large a window 107 px high left 27 px.
	 */
	:global(html[data-bars-unpinned]) .stage.framed {
		--view-height: 100%;
		grid-template-rows: minmax(0, 1fr);
		block-size: calc(100dvh - min(var(--control-h), 44px));
	}

	.center {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 14px;
		block-size: var(--view-height, 100%);
		padding: var(--sp-6);
	}

	/* A long word breaks rather than make the page wider than its window. */
	.center > :global(*) {
		min-inline-size: 0;
		max-inline-size: 100%;
		overflow-wrap: anywhere;
	}

	/* In a window this low a failure begins at the top, so that it says what it is without scrolling. */
	:global(html[data-bars-unpinned]) .center:not([role]) {
		padding-block: 0 var(--safe-bottom);
	}

	:global(html[data-bars-unpinned]) .center:not([role]) > :global(*) {
		padding-block: var(--sp-2);
	}

	.loading {
		display: grid;
		justify-items: center;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.loading span {
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	/* Phones: the title keeps the bar; the tools float at the bottom, the download last. */
	@media (width < 600px) {
		.tools {
			position: fixed;
			inset: auto 12px calc(16px + var(--safe-bottom));
			z-index: var(--z-raised);
			justify-content: center;
			gap: 4px;
			margin-inline: auto;
			inline-size: fit-content;
			padding: 6px;
			border-radius: var(--r-pill);
			background: var(--surface-raised);
			box-shadow: var(--elev-3), var(--inner-light);
		}

		/* What says the page of a PDF stands above the tools. */
		:global(html:not([data-bars-unpinned])) .stage.tooled {
			--pill-end: calc(var(--control-h) + 36px + var(--safe-bottom));
		}

		/* In the middle as before; where that is too low, its end scrolls clear of the tools. */
		:global(html:not([data-bars-unpinned])) .plain .stage.tooled {
			grid-template-rows: minmax(0, 1fr) auto minmax(
					calc(var(--control-h) + 36px + var(--safe-bottom)),
					1fr
				);
		}

		:global(html:not([data-bars-unpinned])) .plain .stage.tooled > :global(*) {
			grid-row: 2;
		}

		/* The bars let go: the tools too, under the title, on as many lines as they need. */
		:global(html[data-bars-unpinned]) .bar {
			flex-wrap: wrap;
		}

		:global(html[data-bars-unpinned]) .tools {
			position: static;
			flex-flow: row wrap;
			flex-basis: 100%;
			padding: 0 0 6px;
			border-radius: 0;
			background: none;
			box-shadow: none;
		}
	}

	/* The names wrap, and the tools keep to the screen. */
	:global(html[data-large-text]) .title,
	:global(html[data-large-text]) .subtitle {
		overflow-wrap: anywhere;
		white-space: normal;
	}

	/* Beside the tools the title keeps some words to a line, or the tools go under it. */
	:global(html[data-large-text]) .bar {
		flex-wrap: wrap;
	}

	:global(html[data-large-text]) .titles {
		flex-basis: min(8rem, 100% - var(--control-h) - 8px);
	}

	:global(html[data-large-text]) .tools {
		gap: 0;
		margin-inline-start: auto;
		max-inline-size: calc(100vw - 24px);
	}

	:global(html[data-large-text]) .tools > :global(*) {
		flex-shrink: 1;
		min-inline-size: 44px;
	}
</style>
