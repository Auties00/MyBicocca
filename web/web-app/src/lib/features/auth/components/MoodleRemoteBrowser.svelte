<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import {
		ALLOWED_CONTROL_KEYS,
		MOODLE_BROWSER_CONFIG_PATH,
		MOODLE_BROWSER_SESSION_PATH,
		clampViewport,
		type BrowserConfigResponse,
		type BrowserSessionPhase,
		type CreateBrowserSessionResponse,
		type ServerBrowserMessage
	} from '@mybicocca/relay/browser-protocol';
	import IconArrowsClockwise from '~icons/ph/arrows-clockwise';
	import IconGlobe from '~icons/ph/globe';
	import IconLockSimple from '~icons/ph/lock-simple';
	import IconShieldWarning from '~icons/ph/shield-warning';
	import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';

	interface Props {
		/** Called once the remote browser intercepts and verifies the Moodle mobile token. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
	}

	let { onauthenticated }: Props = $props();

	let stageEl = $state<HTMLDivElement>();
	let canvasEl = $state<HTMLCanvasElement>();
	let keyboardInputEl = $state<HTMLInputElement>();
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
	let hasFrame = $state(false);
	let errorMessage = $state<string | null>(null);
	let inputFocused = $state(false);
	let inputType = $state('text');

	let remoteWidth = 420;
	let remoteHeight = 620;
	let remoteDpr = 1;

	let ws: WebSocket | null = null;
	let pingTimer: ReturnType<typeof setInterval> | undefined;
	let resizeTimer: ReturnType<typeof setTimeout> | undefined;
	let activeRun = 0;
	let destroyed = false;

	// Touch-drag scrolling state for mobile viewports.
	let touchStartY = 0;
	let touchLastY = 0;
	let touchMoved = false;

	function measureViewport(): { width: number; height: number; dpr: number } {
		const rect = stageEl?.getBoundingClientRect();
		const width =
			rect && rect.width >= 240 ? Math.floor(rect.width) : Math.min(window.innerWidth - 32, 920);
		const height =
			rect && rect.height >= 300
				? Math.floor(rect.height)
				: Math.min(window.innerHeight - 200, 660);
		return clampViewport({
			width,
			height,
			dpr: Math.min(window.devicePixelRatio || 1, 1.5)
		});
	}

	function sendCommand(payload: Record<string, unknown>): void {
		if (ws && ws.readyState === WebSocket.OPEN) {
			ws.send(JSON.stringify(payload));
		}
	}

	function closeSocket(): void {
		clearInterval(pingTimer);
		pingTimer = undefined;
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
		errorMessage = null;
		hasFrame = false;
		phase = 'starting';
		queuePosition = 0;
		estimatedWaitSec = 0;
		currentHost = 'elearning.unimib.it';
		externalIdp = false;

		// Wait one animation frame so the parent Overlay has laid out its final viewport dimensions.
		await new Promise((r) => requestAnimationFrame(() => r(undefined)));
		if (runId !== activeRun || destroyed) return;

		const vp = measureViewport();
		remoteWidth = vp.width;
		remoteHeight = vp.height;
		remoteDpr = vp.dpr;
		syncCanvasResolution();

		try {
			let turnstileToken: string | undefined;
			const cfgRes = await fetch(MOODLE_BROWSER_CONFIG_PATH);
			if (runId !== activeRun || destroyed) return;
			if (cfgRes.ok) {
				const cfg = (await cfgRes.json()) as BrowserConfigResponse;
				if (cfg.turnstileSiteKey) {
					turnstileToken = await obtainTurnstileToken(cfg.turnstileSiteKey);
					if (runId !== activeRun || destroyed) return;
				}
			}

			const res = await fetch(MOODLE_BROWSER_SESSION_PATH, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					viewport: vp,
					...(turnstileToken ? { turnstileToken } : {})
				})
			});
			if (runId !== activeRun || destroyed) return;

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
			// Sync viewport again in case the dialog resized while connecting.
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
				void drawFrame(event.data);
				return;
			}
			if (typeof event.data !== 'string') return;
			let msg: ServerBrowserMessage;
			try {
				msg = JSON.parse(event.data) as ServerBrowserMessage;
			} catch {
				return;
			}

			switch (msg.type) {
				case 'status':
					phase = msg.phase;
					if (typeof msg.position === 'number') queuePosition = msg.position;
					if (typeof msg.estimatedWaitSec === 'number') estimatedWaitSec = msg.estimatedWaitSec;
					break;

				case 'nav':
					currentHost = msg.host;
					externalIdp = msg.externalIdp;
					break;

				case 'input_focus':
					inputFocused = msg.focused;
					if (msg.inputType) inputType = msg.inputType;
					if (msg.focused) {
						keyboardInputEl?.focus({ preventScroll: true });
					}
					break;

				case 'auth_success':
					phase = 'completing';
					closeSocket();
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
			// Custom close code 4001: promoted out of FIFO queue -> immediately reconnect to assigned slot.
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

	function syncCanvasResolution(): void {
		if (!canvasEl) return;
		canvasEl.width = Math.round(remoteWidth * remoteDpr);
		canvasEl.height = Math.round(remoteHeight * remoteDpr);
	}

	async function drawFrame(buffer: ArrayBuffer): Promise<void> {
		if (!canvasEl) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;
		try {
			const bitmap = await createImageBitmap(new Blob([buffer], { type: 'image/jpeg' }));
			if (canvasEl.width !== bitmap.width || canvasEl.height !== bitmap.height) {
				canvasEl.width = bitmap.width;
				canvasEl.height = bitmap.height;
			}
			ctx.drawImage(bitmap, 0, 0);
			bitmap.close();
			hasFrame = true;
		} catch {
			// Ignore malformed partial frame.
		}
	}

	function mapPoint(clientX: number, clientY: number): { x: number; y: number } {
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
		return {
			x: Math.max(
				0,
				Math.min(remoteWidth, Math.round(((clientX - rect.left) / rect.width) * remoteWidth))
			),
			y: Math.max(
				0,
				Math.min(remoteHeight, Math.round(((clientY - rect.top) / rect.height) * remoteHeight))
			)
		};
	}

	function handlePointerDown(event: PointerEvent): void {
		if (!hasFrame) return;
		if (event.pointerType === 'touch') {
			touchStartY = event.clientY;
			touchLastY = event.clientY;
			touchMoved = false;
			return;
		}
		const { x, y } = mapPoint(event.clientX, event.clientY);
		sendCommand({
			type: 'mouse',
			action: 'mousePressed',
			x,
			y,
			button: event.button === 2 ? 'right' : 'left',
			clickCount: Math.max(1, Math.min(3, event.detail || 1))
		});
	}

	function handlePointerMove(event: PointerEvent): void {
		if (!hasFrame || event.pointerType !== 'touch') return;
		const dy = touchLastY - event.clientY;
		if (Math.abs(event.clientY - touchStartY) > 8) touchMoved = true;
		if (touchMoved && Math.abs(dy) >= 2) {
			touchLastY = event.clientY;
			const { x, y } = mapPoint(event.clientX, event.clientY);
			sendCommand({ type: 'mouse', action: 'mouseWheel', x, y, deltaX: 0, deltaY: dy * 1.4 });
		}
	}

	function handlePointerUp(event: PointerEvent): void {
		if (!hasFrame) return;
		const { x, y } = mapPoint(event.clientX, event.clientY);
		if (event.pointerType === 'touch') {
			if (!touchMoved) {
				sendCommand({ type: 'mouse', action: 'mousePressed', x, y, button: 'left', clickCount: 1 });
				sendCommand({
					type: 'mouse',
					action: 'mouseReleased',
					x,
					y,
					button: 'left',
					clickCount: 1
				});
				if (inputFocused) keyboardInputEl?.focus({ preventScroll: true });
			}
			return;
		}
		sendCommand({
			type: 'mouse',
			action: 'mouseReleased',
			x,
			y,
			button: event.button === 2 ? 'right' : 'left',
			clickCount: Math.max(1, Math.min(3, event.detail || 1))
		});
		keyboardInputEl?.focus({ preventScroll: true });
	}

	function handleWheel(event: WheelEvent): void {
		if (!hasFrame) return;
		event.preventDefault();
		const { x, y } = mapPoint(event.clientX, event.clientY);
		sendCommand({
			type: 'mouse',
			action: 'mouseWheel',
			x,
			y,
			deltaX: Math.round(event.deltaX),
			deltaY: Math.round(event.deltaY)
		});
	}

	function handleHiddenInput(event: Event): void {
		const target = event.currentTarget as HTMLInputElement;
		const text = target.value;
		if (text) {
			sendCommand({ type: 'insertText', text });
			target.value = '';
		}
	}

	function handleHiddenKeyDown(event: KeyboardEvent): void {
		if (ALLOWED_CONTROL_KEYS.has(event.key)) {
			event.preventDefault();
			sendCommand({
				type: 'key',
				key: event.key,
				code: event.code,
				keyCode: event.keyCode
			});
		}
	}

	function handleHiddenPaste(event: ClipboardEvent): void {
		const text = event.clipboardData?.getData('text/plain');
		if (text) {
			event.preventDefault();
			for (let i = 0; i < text.length; i += 100) {
				sendCommand({ type: 'insertText', text: text.slice(i, i + 100) });
			}
		}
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
	<div class="toolbar">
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
			onclick={() => void startSession()}
		/>
	</div>

	<div class="stage" bind:this={stageEl}>
		<!-- Transparent 16px input bridges desktop keyboard, paste, and iOS/Android virtual keyboards. -->
		<input
			bind:this={keyboardInputEl}
			class="keyboard-bridge"
			type={inputType === 'password' ? 'password' : 'text'}
			inputmode={inputType === 'email' ? 'email' : inputType === 'tel' ? 'tel' : 'text'}
			autocomplete="off"
			autocapitalize="off"
			autocorrect="off"
			spellcheck={false}
			aria-label={m.onboarding_elearning_tap_hint()}
			oninput={handleHiddenInput}
			onkeydown={handleHiddenKeyDown}
			onpaste={handleHiddenPaste}
		/>

		<canvas
			bind:this={canvasEl}
			class={['screen', { visible: hasFrame && !errorMessage }]}
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={handlePointerUp}
			onwheel={handleWheel}
			oncontextmenu={(e) => e.preventDefault()}
		></canvas>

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
		{:else if !hasFrame || phase === 'completing' || phase === 'queued'}
			<div class="overlay-state" role="status">
				<Spinner size={28} />
				<p class="state-text">{statusText}</p>
			</div>
		{/if}
	</div>

	<p class="hint">{m.onboarding_elearning_tap_hint()}</p>
</div>

<style>
	.remote-browser {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: 10px;
		block-size: 100%;
		min-block-size: 0;
	}

	.toolbar {
		display: flex;
		align-items: center;
		gap: 8px;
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
		border-radius: var(--r-sm);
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
		min-block-size: min(56dvh, 480px);
		block-size: min(68dvh, 660px);
		overflow: hidden;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
	}

	.keyboard-bridge {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
		inline-size: 1px;
		block-size: 1px;
		opacity: 0;
		pointer-events: none;
		/* 16px prevents iOS Safari viewport zoom when programmatically focused. */
		font-size: 16px;
	}

	.screen {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: contain;
		opacity: 0;
		cursor: pointer;
		touch-action: none;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	.screen.visible {
		opacity: 1;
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

	.hint {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
		text-align: center;
	}

	@media (width < 600px) {
		.stage {
			min-block-size: 56dvh;
			block-size: 62dvh;
		}
	}
</style>
