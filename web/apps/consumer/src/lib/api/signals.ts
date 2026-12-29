/** Older mobile engines have AbortController but lack the static signal helpers. */
export function deadline(ms: number): AbortSignal {
	if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
	return anySignal([], ms);
}

/**
 * Aborts as soon as any of `signals` does, or, given `ms`, once that long has passed. Where it is
 * made by hand, it lets go of them as it aborts: its timer stops and its listeners leave the signals
 * that did not abort.
 */
export function anySignal(signals: AbortSignal[], ms?: number): AbortSignal {
	const timed = ms !== undefined;
	// One signal is its own combination, and holds no listener that only an abort would remove.
	if (!timed && signals.length === 1) return signals[0];
	if (
		typeof AbortSignal.any === 'function' &&
		(!timed || typeof AbortSignal.timeout === 'function')
	) {
		return AbortSignal.any(timed ? [AbortSignal.timeout(ms), ...signals] : signals);
	}
	const aborted = signals.find((signal) => signal.aborted);
	if (aborted) return aborted;
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const abort = (reason: unknown) => {
		clearTimeout(timer);
		for (const signal of signals) signal.removeEventListener('abort', onAbort);
		controller.abort(reason);
	};
	function onAbort(this: AbortSignal) {
		abort(this.reason);
	}
	if (timed)
		timer = setTimeout(() => abort(new DOMException('Request timed out', 'TimeoutError')), ms);
	for (const signal of signals) signal.addEventListener('abort', onAbort);
	return controller.signal;
}
