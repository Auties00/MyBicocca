<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import {
		MOODLE_BROWSER_SESSION_PATH,
		clampViewport,
		type ClientBrowserMessage,
		type CreateBrowserSessionResponse,
		type ServerBrowserMessage
	} from '@mybicocca/relay/browser-protocol';
	import type { ElearningErrorCode, MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { DomMirrorController } from '../domMirrorClient.ts';
	import { followFormKeyboard, holdsFocus } from '../formRoom.ts';
	import { GOING_AWAY, LeaveHold } from '../leaveHold.ts';

	interface Props {
		/** Called once the remote browser intercepts and verifies the Moodle mobile token. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
		/**
		 * Called when starting or maintaining the remote browser session fails, or it ends without all of
		 * its tokens; `code` is what the page that opened the sign-in is told.
		 */
		onerror?: (message: string, code: ElearningErrorCode) => void;
		/** Called when the student goes back to the app without signing in. */
		ongiveup: () => void;
	}

	let { onauthenticated, onerror, ongiveup }: Props = $props();

	let stageEl = $state<HTMLDivElement>();
	let mirrorHostEl = $state<HTMLDivElement>();
	let turnstileEl = $state<HTMLDivElement>();
	let awaitingTurnstile = $state(false);
	let turnstileWidgetId: string | null = null;

	interface TurnstileApi {
		render(
			container: HTMLElement,
			options: {
				sitekey: string;
				theme?: 'auto' | 'light' | 'dark';
				callback: (token: string) => void;
				'error-callback'?: () => void;
				'expired-callback'?: () => void;
			}
		): string;
		remove(widgetId: string): void;
	}

	function loadTurnstileScript(): Promise<TurnstileApi> {
		const win = window as unknown as { turnstile?: TurnstileApi };
		if (win.turnstile) return Promise.resolve(win.turnstile);
		return new Promise<TurnstileApi>((resolve, reject) => {
			const existing = document.querySelector<HTMLScriptElement>(
				'script[data-cf-turnstile="true"]'
			);
			if (existing) {
				existing.addEventListener('load', () =>
					win.turnstile ? resolve(win.turnstile) : reject(new Error('Turnstile unavailable'))
				);
				existing.addEventListener('error', () => reject(new Error('Turnstile failed to load')));
				return;
			}
			const script = document.createElement('script');
			script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
			script.async = true;
			script.defer = true;
			script.dataset.cfTurnstile = 'true';
			script.onload = () =>
				win.turnstile ? resolve(win.turnstile) : reject(new Error('Turnstile unavailable'));
			script.onerror = () => reject(new Error('Turnstile failed to load'));
			document.head.appendChild(script);
		});
	}

	function clearTurnstile(): void {
		awaitingTurnstile = false;
		const win = window as unknown as { turnstile?: TurnstileApi };
		if (turnstileWidgetId && win.turnstile) {
			try {
				win.turnstile.remove(turnstileWidgetId);
			} catch {
				// Ignore widget teardown errors.
			}
		}
		turnstileWidgetId = null;
	}

	async function obtainTurnstileToken(siteKey: string): Promise<string> {
		const api = await loadTurnstileScript();
		awaitingTurnstile = true;
		await new Promise((r) => requestAnimationFrame(() => r(undefined)));
		if (!turnstileEl) throw new Error('Turnstile mount unavailable');
		return await new Promise<string>((resolve, reject) => {
			turnstileWidgetId = api.render(turnstileEl!, {
				sitekey: siteKey,
				theme: 'auto',
				callback: (token) => {
					clearTurnstile();
					resolve(token);
				},
				'error-callback': () => {
					clearTurnstile();
					reject(new Error('Verification failed. Please try again.'));
				},
				'expired-callback': () => {
					clearTurnstile();
					reject(new Error('Verification expired. Please try again.'));
				}
			});
		});
	}

	let hasPainted = $state(false);
	/* Signed in, and the tokens on their way: too late to give up, and an end comes by itself. */
	let completing = $state(false);
	/* The keyboard is up for a field of the form: what it leaves of the screen is the form's alone. */
	let typing = $state(false);

	let remoteWidth = 420;
	let remoteHeight = 640;
	let remoteDpr = 1;

	let ws: WebSocket | null = null;
	let mirror: DomMirrorController | null = null;
	let pingTimer: ReturnType<typeof setInterval> | undefined;
	let resizeTimer: ReturnType<typeof setTimeout> | undefined;
	let activeRun = 0;
	let destroyed = false;
	let failed = false;
	let authenticated = false;
	/* A socket or session request ending as the page leaves is not a failure (leaveHold.ts). */
	const hold = new LeaveHold();
	let pendingChunks: Record<string, { parts: string[]; received: number }> = Object.create(null);

	function measureViewport(): { width: number; height: number; dpr: number } {
		const rect = stageEl?.getBoundingClientRect();
		const width = rect && rect.width >= 240 ? Math.floor(rect.width) : window.innerWidth;
		const height = rect && rect.height >= 300 ? Math.floor(rect.height) : window.innerHeight;
		return clampViewport({
			width,
			height,
			dpr: window.devicePixelRatio || 1
		});
	}

	function sendCommand(payload: ClientBrowserMessage): void {
		if (ws && ws.readyState === WebSocket.OPEN) {
			ws.send(JSON.stringify(payload));
		}
	}

	function destroyMirror(): void {
		mirror?.destroy();
		mirror = null;
	}

	function closeSocket(): void {
		clearInterval(pingTimer);
		pingTimer = undefined;
		pendingChunks = Object.create(null);
		if (ws) {
			const current = ws;
			ws = null;
			current.onopen = null;
			current.onmessage = null;
			current.onerror = null;
			current.onclose = null;
			try {
				current.close(1000, 'client_closed');
			} catch {
				// Ignore close errors.
			}
		}
	}

	function reportError(message: string, code: ElearningErrorCode = 'signin_failed'): void {
		// The relay may be completing, and still fail; once the tokens are here nothing does.
		if (failed || destroyed || authenticated) return;
		failed = true;
		clearTurnstile();
		closeSocket();
		destroyMirror();
		onerror?.(message || m.onboarding_elearning_error_invalid(), code);
	}

	async function startSession(): Promise<void> {
		const runId = ++activeRun;
		hold.reset();
		closeSocket();
		destroyMirror();
		failed = false;
		authenticated = false;
		hasPainted = false;
		completing = false;

		await new Promise((r) => requestAnimationFrame(() => r(undefined)));
		if (runId !== activeRun || destroyed || !mirrorHostEl) return;

		const vp = measureViewport();
		remoteWidth = vp.width;
		remoteHeight = vp.height;
		remoteDpr = vp.dpr;

		mirror = new DomMirrorController({
			container: mirrorHostEl,
			onCommand: (cmd) => sendCommand(cmd),
			onFirstPaint: () => {
				if (runId === activeRun && !destroyed) hasPainted = true;
			}
		});

		try {
			const postSession = (turnstileToken?: string) =>
				fetch(MOODLE_BROWSER_SESSION_PATH, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						viewport: vp,
						...(turnstileToken ? { turnstileToken } : {})
					})
				});

			let res = await postSession();
			if (runId !== activeRun || destroyed) return;

			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as {
					error?: string;
					message?: string;
					turnstileSiteKey?: string;
				};
				if (res.status === 403 && err.error === 'turnstile_required' && err.turnstileSiteKey) {
					const token = await obtainTurnstileToken(err.turnstileSiteKey);
					if (runId !== activeRun || destroyed) return;
					res = await postSession(token);
					if (runId !== activeRun || destroyed) return;
				} else {
					reportError(err.message ?? m.onboarding_elearning_error_invalid());
					return;
				}
			}

			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				reportError(err.message ?? m.onboarding_elearning_error_invalid());
				return;
			}
			const created = (await res.json()) as CreateBrowserSessionResponse;
			if (runId !== activeRun || destroyed) return;

			connectWs(created.wsPath, runId);
		} catch (err) {
			failUnlessLeaving(
				runId,
				err instanceof Error && err.message ? err.message : m.onboarding_elearning_error_invalid()
			);
		}
	}

	/* The session of run `runId` ended on the page's side: a failure, unless the page is leaving. */
	function failUnlessLeaving(runId: number, message: string, goingAway = false): void {
		if (runId !== activeRun || destroyed) return;
		hold.end(() => {
			if (runId === activeRun && !destroyed) reportError(message);
		}, goingAway);
	}

	function handleServerMessage(msg: ServerBrowserMessage): void {
		switch (msg.type) {
			case 'chunk': {
				if (msg.total <= 0 || msg.index < 0 || msg.index >= msg.total) return;
				let entry = pendingChunks[msg.id];
				if (!entry) {
					entry = { parts: new Array<string>(msg.total), received: 0 };
					pendingChunks[msg.id] = entry;
				}
				if (entry.parts[msg.index] === undefined) entry.received++;
				entry.parts[msg.index] = msg.data;
				if (entry.received === msg.total) {
					delete pendingChunks[msg.id];
					try {
						const reassembled = JSON.parse(entry.parts.join('')) as ServerBrowserMessage;
						if (reassembled.type !== 'chunk') handleServerMessage(reassembled);
					} catch {
						// Ignore malformed reassembled payload.
					}
				}
				return;
			}

			case 'status':
				completing = msg.phase === 'completing';
				break;

			case 'nav':
				break;

			case 'ps_message':
				mirror?.applyPhantomStreamMessage(msg.docSeq, msg.psType, msg.payload);
				break;

			case 'dom_stylesheet':
				mirror?.applyStylesheet(msg);
				break;

			case 'dom_canvas':
				mirror?.applyCanvasSnapshot(msg.docSeq, msg.nodeId, msg.dataUrl);
				break;

			case 'auth_success':
				authenticated = true;
				closeSocket();
				destroyMirror();
				void onauthenticated({
					wsToken: msg.wsToken,
					privateToken: msg.privateToken
				});
				break;

			case 'error':
				reportError(
					msg.message,
					msg.code === 'no_private_token' ? 'no_private_token' : 'signin_failed'
				);
				break;
		}
	}

	function connectWs(wsPath: string, runId: number): void {
		closeSocket();
		const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const socket = new WebSocket(`${proto}//${location.host}${wsPath}`);
		socket.binaryType = 'arraybuffer';
		ws = socket;

		socket.onopen = () => {
			if (runId !== activeRun || destroyed) {
				socket.close();
				return;
			}
			const current = measureViewport();
			if (
				Math.abs(current.width - remoteWidth) >= 4 ||
				Math.abs(current.height - remoteHeight) >= 4
			) {
				remoteWidth = current.width;
				remoteHeight = current.height;
				remoteDpr = current.dpr;
				sendCommand({ type: 'resize', ...current });
			}
			pingTimer = setInterval(() => sendCommand({ type: 'ping' }), 20_000);
		};

		socket.onmessage = (event) => {
			if (runId !== activeRun || destroyed) return;
			if (event.data instanceof ArrayBuffer) {
				mirror?.applyAssetFrame(event.data);
				return;
			}
			if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
				void event.data.arrayBuffer().then((buf) => {
					if (runId === activeRun && !destroyed) mirror?.applyAssetFrame(buf);
				});
				return;
			}
			if (typeof event.data !== 'string') return;
			let msg: ServerBrowserMessage;
			try {
				msg = JSON.parse(event.data) as ServerBrowserMessage;
			} catch {
				return;
			}
			handleServerMessage(msg);
		};

		socket.onerror = () => failUnlessLeaving(runId, m.onboarding_elearning_error_invalid());

		socket.onclose = (ev) => {
			clearInterval(pingTimer);
			pingTimer = undefined;
			if (runId !== activeRun || destroyed) return;
			if (ev.code === 4001) {
				connectWs(wsPath, runId);
				return;
			}
			failUnlessLeaving(runId, m.onboarding_elearning_error_invalid(), ev.code === GOING_AWAY);
		};
	}

	function syncResize(): void {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => {
			if (!ws || ws.readyState !== WebSocket.OPEN) return;
			const next = measureViewport();
			if (
				Math.abs(next.width - remoteWidth) < 4 &&
				Math.abs(next.height - remoteHeight) < 4 &&
				Math.abs(next.dpr - remoteDpr) < 0.05
			) {
				return;
			}
			remoteWidth = next.width;
			remoteHeight = next.height;
			remoteDpr = next.dpr;
			sendCommand({ type: 'resize', ...next });
		}, 140);
	}

	onMount(() => {
		void startSession();

		const ro = new ResizeObserver(syncResize);
		if (stageEl) ro.observe(stageEl);
		const unfollow = followFormKeyboard(
			() => holdsFocus(mirrorHostEl),
			(up) => (typing = up)
		);

		return () => {
			ro.disconnect();
			unfollow();
			clearTimeout(resizeTimer);
		};
	});

	/* Shown again from the back-forward cache: an end held or come while it was gone, or a socket
	   that did not survive it, is the failure it would have been. A session still being asked for
	   (no socket yet) or a socket reconnecting goes on. */
	function pageShown(event: PageTransitionEvent): void {
		const lost = hold.shown(event.persisted);
		if (lost || (event.persisted && ws && ws.readyState >= WebSocket.CLOSING))
			reportError(m.onboarding_elearning_error_invalid());
	}

	onDestroy(() => {
		destroyed = true;
		hold.reset();
		clearTimeout(resizeTimer);
		clearTurnstile();
		closeSocket();
		destroyMirror();
	});
</script>

<svelte:window
	onresize={syncResize}
	onbeforeunload={() => hold.leaving()}
	onpagehide={() => hold.hidden()}
	onpageshow={pageShown}
	onpointerdowncapture={() => hold.staying()}
	onkeydowncapture={() => hold.staying()}
/>

<div class={['remote-browser', { typing }]}>
	<!-- A page opened from an iPhone's Home Screen has no bar of the browser's, and nothing else closes it. -->
	<div class="app-bar">
		<Button variant="ghost" icon={IconArrowLeft} loading={completing} onclick={() => ongiveup()}>
			{m.auth_back_to_app()}
		</Button>
	</div>
	<div class="stage" bind:this={stageEl}>
		<div class={['mirror-host', { visible: hasPainted }]} bind:this={mirrorHostEl}></div>

		{#if awaitingTurnstile}
			<div class="turnstile-layer" role="status">
				<div bind:this={turnstileEl}></div>
			</div>
		{/if}
	</div>
</div>

<style>
	/*
	 * Pinned to what the screen shows: with the keyboard up, iOS scrolls the page to the focused field
	 * while this takes the visible height, and left at the page's top it was scrolled out of sight
	 * (iOS 15.5 turned: the sign-in gone, a caret over an empty page). Firefox on an unfolded foldable
	 * leaves part of the width out of sight after typing: the university's page is laid out for the rest.
	 */
	.remote-browser {
		position: fixed;
		inset-inline: var(--vv-left) var(--vv-right);
		inset-block-start: var(--vv-top, 0px);
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		block-size: var(--vv-height, 100dvh);
		inline-size: calc(100% - var(--vv-left) - var(--vv-right));
		padding: 0 var(--safe-right) var(--sheet-safe-bottom) var(--safe-left);
		background: #fff;
		color-scheme: light;
		overflow: hidden;
	}

	/* Below the clock and the notch, which the app's row is under otherwise. */
	.remote-browser.typing {
		padding-block-start: var(--safe-top);
	}

	.typing .app-bar {
		display: none;
	}

	/*
	 * The app's own row, above the university's page and never over it: the stage below is what is
	 * left, and the page is laid out for that. Its colours are a pair, whichever theme they are of.
	 */
	.app-bar {
		display: flex;
		margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));
		padding: calc(4px + var(--safe-top)) calc(4px + var(--safe-right)) 4px
			calc(4px + var(--safe-left));
		border-block-end: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
	}

	.stage {
		position: relative;
		grid-row: 2;
		inline-size: 100%;
		block-size: 100%;
		min-block-size: 0;
		overflow: hidden;
		background: #fff;
	}

	.mirror-host {
		inline-size: 100%;
		block-size: 100%;
		opacity: 0;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	.mirror-host.visible {
		opacity: 1;
	}

	.mirror-host :global([data-phantomstream-ui='viewer']) {
		position: relative;
		inline-size: 100%;
		block-size: 100%;
	}

	.mirror-host :global([data-phantomstream-ui='viewer'] > iframe) {
		display: block !important;
		width: 100% !important;
		height: 100% !important;
		inline-size: 100% !important;
		block-size: 100% !important;
		inset: 0 !important;
		transform: none !important;
		border: 0;
		background: #fff;
		color-scheme: light;
	}

	.turnstile-layer {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 24px;
		background: #fff;
	}
</style>
