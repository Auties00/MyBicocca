/** Older mobile engines have AbortController but lack the static signal helpers. */
export function deadline(ms: number): AbortSignal {
	if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
	const controller = new AbortController();
	setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), ms);
	return controller.signal;
}

export function anySignal(signals: AbortSignal[]): AbortSignal {
	if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
	const aborted = signals.find((signal) => signal.aborted);
	if (aborted) return aborted;
	const controller = new AbortController();
	function abort(this: AbortSignal) {
		for (const signal of signals) signal.removeEventListener('abort', abort);
		controller.abort(this.reason);
	}
	for (const signal of signals) signal.addEventListener('abort', abort);
	return controller.signal;
}
