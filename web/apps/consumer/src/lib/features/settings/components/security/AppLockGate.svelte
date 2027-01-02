<script lang="ts">
	import { appLock } from '../../lock/appLock.svelte.ts';
	import {
		aloneOnPaper,
		hidePage,
		keepBehindLock,
		neverOpen,
		onceClosed
	} from '../../lock/behindLock.svelte.ts';
	import { outsideMenus } from '#lib/ui/modal.svelte.ts';
	import { markModal } from '#lib/ui/modalMark.ts';
	import { keepTabInside } from '#lib/ui/tabWrap.ts';
	import LockScreen from './LockScreen.svelte';

	let dialog = $state<HTMLDialogElement>();
	/** Where focus was when the lock came down, to give it back on unlock. */
	let returnTo: HTMLElement | null = null;
	/* Tab goes round inside it, never out to the browser's interface. */
	let releaseTab: (() => void) | null = null;
	let releasePage: (() => void) | null = null;
	let releasePaper: (() => void) | null = null;
	const letGo = () => {
		releaseTab?.();
		releaseTab = null;
		releasePage?.();
		releasePage = null;
		releasePaper?.();
		releasePaper = null;
	};

	$effect(() => appLock.watch());
	$effect(() => letGo);
	keepBehindLock();

	const guard = neverOpen(() => !!dialog?.open, open);

	function open() {
		if (!appLock.locked || !dialog?.isConnected || dialog.open) return;
		returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		show();
	}

	function show() {
		if (!dialog) return;
		dialog.showModal();
		releasePaper ??= aloneOnPaper(dialog);
		hidePage(false);
		releaseTab ??= keepTabInside(dialog);
		releasePage ??= markModal();
		dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
	}

	// A modal dialog: the app behind it is inert and hidden until the PIN is right.
	$effect(() => {
		if (!dialog) return;
		if (appLock.locked && !dialog.open) {
			void onceClosed(open);
		} else if (!appLock.locked) {
			hidePage(false);
			if (dialog.open) dialog.close();
		}
	});

	/*
	 * Chrome lets a second Escape close a modal dialog whatever `cancel` does, when no new user
	 * activation came between the two: a gate closed that way while still locked comes straight back.
	 */
	function closed() {
		if (appLock.locked) {
			guard();
			show();
			return;
		}
		letGo();
		const had = returnTo?.isConnected ? returnTo : document.querySelector('#main h1');
		if (dialog && had instanceof HTMLElement) {
			/* In a menu that closed as the lock came: its button. */
			const target = had.getClientRects().length > 0 ? had : outsideMenus(had, dialog);
			target.focus({ preventScroll: true });
		}
		returnTo = null;
	}
</script>

<!--
	Mounted once by the signed-in shell. Escape does nothing here: the only way out is the PIN, or
	signing out.
-->
<dialog
	class="gate"
	bind:this={dialog}
	aria-labelledby="app-lock-title"
	closedby="none"
	oncancel={(event) => event.preventDefault()}
	onclose={closed}
>
	{#if appLock.locked}<LockScreen />{/if}
</dialog>

<style>
	.gate {
		position: fixed;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		max-inline-size: none;
		max-block-size: none;
		margin: 0;
		/* What it asks for stands in the middle of what the screen shows of a wider page (viewport.ts). */
		padding: 0 var(--vv-right) 0 var(--vv-left);
		border: 0;
		overflow: auto;
		background: var(--bg);
		color: var(--text);
	}

	.gate::backdrop {
		background: var(--bg, Canvas);
	}

	@media print {
		:global([data-holds-lock] > :not([data-holds-lock]):not([data-lock])) {
			display: none !important;
		}
	}
</style>
