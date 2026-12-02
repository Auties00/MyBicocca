<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import {
		MOODLE_BROWSER_SESSION_PATH,
		clampViewport,
		type BrowserSessionPhase,
		type ClientBrowserMessage,
		type CreateBrowserSessionResponse,
		type ServerBrowserMessage
	} from '@mybicocca/relay/browser-protocol';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconArrowsClockwise from '~icons/ph/arrows-clockwise';
	import IconGlobe from '~icons/ph/globe';
	import IconLockSimple from '~icons/ph/lock-simple';
	import IconShieldWarning from '~icons/ph/shield-warning';
	import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import { DomMirrorController } from '../domMirrorClient.ts';

	interface Props {
		/** Called once the remote browser intercepts and verifies the Moodle mobile token. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
	}

	let { onauthenticated }: Props = $props();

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

	let phase = $state<BrowserSessionPhase>('starting');
	let queuePosition = $state(0);
	let estimatedWaitSec = $state(0);
	let currentHost = $state('elearning.unimib.it');
	let externalIdp = $state(false);
	let canGoBack = $state(false);
	let hasPainted = $state(false);
	let errorMessage = $state<string | null>(null);

	let remoteWidth = 420;
	let remoteHeight = 640;
	let remoteDpr = 1;

	let ws: WebSocket | null = null;
	let mirror: DomMirrorController | null = null;
	let pingTimer: ReturnType<typeof setInterval> | undefined;
	let resizeTimer: ReturnType<typeof setTimeout> | undefined;
	let activeRun = 0;
	let destroyed = false;
	let pendingChunks: Record<string, { parts: string[]; received: number }> = Object.create(null);

	function measureViewport(): { width: number; height: number; dpr: number } {
		const rect = stageEl?.getBoundingClientRect();
		const width = rect && rect.width >= 240 ? Math.floor(rect.width) : window.innerWidth;
		const height =
			rect && rect.height >= 300 ? Math.floor(rect.height) : Math.max(360, window.innerHeight - 52);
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

	async function startSession(): Promise<void> {
		const runId = ++activeRun;
		closeSocket();
		destroyMirror();
		errorMessage = null;
		hasPainted = false;
		phase = 'starting';
		queuePosition = 0;
		estimatedWaitSec = 0;
		currentHost = 'elearning.unimib.it';
		externalIdp = false;
		canGoBack = false;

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
					errorMessage = err.message ?? m.onboarding_elearning_error_invalid();
					return;
				}
			}

			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string };
				errorMessage = err.message ?? m.onboarding_elearning_error_invalid();
				return;
			}
			const created = (await res.json()) as CreateBrowserSessionResponse;
			if (runId !== activeRun || destroyed) return;

			if (created.queuePosition > 0) {
				phase = 'queued';
				queuePosition = created.queuePosition;
				estimatedWaitSec = created.estimatedWaitSec;
			}

			connectWs(created.wsPath, runId);
		} catch {
			if (runId === activeRun && !destroyed) {
				errorMessage = m.onboarding_elearning_error_invalid();
			}
		}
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
				phase = msg.phase;
				if (typeof msg.position === 'number') queuePosition = msg.position;
				if (typeof msg.estimatedWaitSec === 'number') estimatedWaitSec = msg.estimatedWaitSec;
				break;

			case 'nav':
				currentHost = msg.host;
				externalIdp = msg.externalIdp;
				canGoBack = msg.canGoBack;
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
				phase = 'completing';
				closeSocket();
				destroyMirror();
				void onauthenticated({
					wsToken: msg.wsToken,
					privateToken: msg.privateToken
				});
				break;

			case 'error':
				errorMessage = msg.message || m.onboarding_elearning_error_invalid();
				closeSocket();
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
			if (typeof event.data !== 'string') return;
			let msg: ServerBrowserMessage;
			try {
				msg = JSON.parse(event.data) as ServerBrowserMessage;
			} catch {
				return;
			}
			handleServerMessage(msg);
		};

		socket.onerror = () => {
			if (runId === activeRun && !destroyed && !errorMessage && phase !== 'completing') {
				errorMessage = m.onboarding_elearning_error_invalid();
			}
		};

		socket.onclose = (ev) => {
			clearInterval(pingTimer);
			pingTimer = undefined;
			if (runId !== activeRun || destroyed) return;
			if (ev.code === 4001) {
				phase = 'starting';
				queuePosition = 0;
				connectWs(wsPath, runId);
				return;
			}
			if (!errorMessage && phase !== 'completing') {
				errorMessage = m.onboarding_elearning_error_invalid();
			}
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

		return () => {
			ro.disconnect();
			clearTimeout(resizeTimer);
		};
	});

	onDestroy(() => {
		destroyed = true;
		clearTimeout(resizeTimer);
		clearTurnstile();
		closeSocket();
		destroyMirror();
	});

	const statusText = $derived.by(() => {
		switch (phase) {
			case 'queued':
				return m.onboarding_elearning_queued({
					position: queuePosition,
					seconds: Math.max(2, estimatedWaitSec)
				});
			case 'starting':
				return m.onboarding_elearning_connecting();
			case 'navigating':
				return m.onboarding_elearning_navigating();
			case 'completing':
				return m.onboarding_elearning_completing();
			default:
				return '';
		}
	});
</script>

<svelte:window onresize={syncResize} />

<div class="remote-browser">
	<header class="toolbar">
		<IconButton
			icon={IconArrowLeft}
			label={m.ui_back()}
			disabled={!canGoBack || !hasPainted}
			onclick={() => sendCommand({ type: 'nav_back' })}
		/>

		<div class={['domain-bar', { external: externalIdp }]}>
			{#if externalIdp}
				<IconGlobe aria-hidden="true" />
			{:else}
				<IconLockSimple aria-hidden="true" />
			{/if}
			<span class="host" translate="no">{currentHost}</span>
			{#if externalIdp}
				<span class="badge">{m.onboarding_elearning_external_idp()}</span>
			{/if}
		</div>

		<IconButton
			icon={IconArrowsClockwise}
			label={m.onboarding_error_retry()}
			onclick={() =>
				hasPainted && !errorMessage ? sendCommand({ type: 'nav_reload' }) : void startSession()}
		/>
	</header>

	<div class="stage" bind:this={stageEl}>
		<div
			class={['mirror-host', { visible: hasPainted && !errorMessage }]}
			bind:this={mirrorHostEl}
		></div>

		{#if errorMessage}
			<div class="overlay-state" role="alert">
				<span class="state-icon danger"><IconShieldWarning aria-hidden="true" /></span>
				<p class="state-text">{errorMessage}</p>
				<Button variant="solid" icon={IconArrowsClockwise} onclick={() => void startSession()}>
					{m.onboarding_error_retry()}
				</Button>
			</div>
		{:else if awaitingTurnstile}
			<div class="overlay-state" role="status">
				<div bind:this={turnstileEl}></div>
			</div>
		{:else if !hasPainted || phase === 'completing' || phase === 'queued'}
			<div class="overlay-state" role="status">
				<Spinner size={28} />
				<p class="state-text">{statusText}</p>
			</div>
		{/if}
	</div>
</div>

<style>
	.remote-browser {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		block-size: var(--vv-height, 100dvh);
		inline-size: 100%;
		padding-block-end: calc(var(--vv-bottom) + var(--sheet-safe-bottom));
		background: var(--bg);
		overflow: hidden;
	}

	.toolbar {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: calc(8px + var(--safe-top)) calc(12px + var(--safe-right)) 8px
			calc(12px + var(--safe-left));
		background: var(--surface);
		box-shadow: inset 0 -1px 0 var(--hairline);
		min-inline-size: 0;
	}

	.domain-bar {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 8px;
		min-inline-size: 0;
		min-block-size: var(--control-h-sm);
		padding: 6px 12px;
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.domain-bar :global(svg) {
		flex-shrink: 0;
		inline-size: 15px;
		block-size: 15px;
		color: var(--success);
	}

	.domain-bar.external :global(svg) {
		color: var(--info);
	}

	.host {
		overflow: hidden;
		color: var(--text);
		font-weight: 550;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.badge {
		margin-inline-start: auto;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--info-container);
		color: var(--on-info-container);
		font-size: 0.7rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.stage {
		position: relative;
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
		inline-size: 100% !important;
		block-size: 100% !important;
		inset: 0 !important;
		transform: none !important;
		border: 0;
		background: #fff;
	}

	.overlay-state {
		position: absolute;
		inset: 0;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 14px;
		padding: 24px;
		background: color-mix(in oklch, var(--surface) 92%, transparent);
		backdrop-filter: blur(8px);
		text-align: center;
	}

	.state-icon {
		display: grid;
		place-items: center;
		inline-size: 48px;
		block-size: 48px;
		border-radius: var(--r-md);
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.state-icon :global(svg) {
		inline-size: 24px;
		block-size: 24px;
	}

	.state-text {
		max-inline-size: 36ch;
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}
</style>
