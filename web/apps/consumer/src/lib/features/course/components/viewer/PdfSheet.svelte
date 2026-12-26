<!--
	A PDF over the page it was asked for on, in the app's own reader: where the app runs inside another
	app, which has no tab for it and may drop a download (see `openPdf`). It has a place in the history,
	so Back closes it and keeps the page.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import IconMagnifyingGlassMinus from '~icons/ph/magnifying-glass-minus';
	import IconMagnifyingGlassPlus from '~icons/ph/magnifying-glass-plus';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { pdfOverPage } from '#lib/ui/shownPdf.svelte.ts';
	import PdfView from './PdfView.svelte';

	const ZOOMS = [1, 1.5, 2, 3];
	let zoom = $state(0);

	const file = $derived(pdfOverPage.file);
	const placed = $derived((page.state as { pdf?: true }).pdf === true);

	/* It goes with the account it was opened in, here or in another tab, and with its page. */
	$effect(() => {
		void session.activeId;
		untrack(() => pdfOverPage.drop());
		return () => pdfOverPage.drop();
	});
	afterNavigate(({ from, to }) => {
		if (from?.url.pathname !== to?.url.pathname) pdfOverPage.drop();
	});

	/* A document takes a place in the history, and the next one that same place. */
	$effect(() => {
		if (!file) return;
		untrack(() => {
			zoom = 0;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address it is on
			void goto(`${page.url.pathname}${page.url.search}`, {
				shallow: true,
				replace: placed,
				state: { ...page.state, pdf: true } as App.PageState
			});
		});
		/* The place is left, by Back or by the close button's `history.back`. */
		let was = false;
		$effect(() => {
			if (was && !placed) pdfOverPage.file = undefined;
			was = placed;
		});
	});

	/*
	 * A place without a document (Forward after closing it) is left, or Back would seem to do nothing.
	 * The page loaded again with one open is not told of it, and its first Back does nothing.
	 */
	$effect(() => {
		if (!placed || file) return;
		const timer = setTimeout(() => history.back());
		return () => clearTimeout(timer);
	});
</script>

{#if file}
	<Overlay open={placed} title={file.title} size="xl" onclose={() => history.back()}>
		{#snippet actions()}
			<IconButton
				icon={IconMagnifyingGlassMinus}
				label={m.course_pdf_zoom_out()}
				disabled={zoom === 0}
				onclick={() => zoom--}
			/>
			<IconButton
				icon={IconMagnifyingGlassPlus}
				label={m.course_pdf_zoom_in()}
				disabled={zoom === ZOOMS.length - 1}
				onclick={() => zoom++}
			/>
		{/snippet}
		<div class="paper">
			<!-- White in dark mode too: its codes are to be scanned. -->
			{#key file}
				<PdfView bytes={file.bytes} name={file.name} dark={false} zoom={ZOOMS[zoom]} />
			{/key}
		</div>
	</Overlay>
{/if}

<style>
	/* The reader scrolls, not the sheet, so it needs a height: what the sheet's heading leaves. */
	.paper {
		block-size: calc(var(--vv-height, 100dvh) - var(--safe-top) - 130px);
		min-block-size: 200px;
		border-radius: var(--r-md);
		overflow: hidden;
	}
</style>
