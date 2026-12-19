export async function paint(s: string) {
	const control = document.querySelector<HTMLElement>(s)!;
	const target = control.tagName === 'INPUT' ? control.parentElement! : control;
	target.dataset.originalStyle = target.style.cssText;
	if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
	// A field holds no marks of its own: they go in its parent, over the field's own box, which in a
	// tall parent is not the parent's middle.
	const box = control.getBoundingClientRect(),
		around = target.getBoundingClientRect();
	const field = control !== target;
	const y = (offset: number) =>
		field ? box.top - around.top - target.clientTop + target.scrollTop + offset + 'px' : null;
	const left = field
		? box.left - around.left - target.clientLeft + target.scrollLeft + box.width / 2 + 'px'
		: '50%';
	// A tall control (an event's card) is pressed around the middle of what of it shows: a timeline
	// that scrolls may cut it off, and a mark on that edge is only half there.
	const tall = !field && box.height > 88;
	let shown = [box.top, box.bottom];
	for (let p = control.parentElement; tall && p; p = p.parentElement)
		if (getComputedStyle(p).overflow !== 'visible') {
			const r = p.getBoundingClientRect();
			shown = [Math.max(shown[0], r.top), Math.min(shown[1], r.bottom)];
		}
	shown = [Math.max(shown[0], 0), Math.min(shown[1], innerHeight)];
	const middle = (shown[0] + shown[1]) / 2 - box.top;
	const spread = Math.max(8, Math.min(22, (shown[1] - shown[0]) / 2 - 10));
	for (const [top, color] of [
		[y(4) ?? (tall ? middle - spread + 'px' : '4px'), '#ff00a5'],
		[y(box.height / 2) ?? (tall ? middle + 'px' : '50%'), '#00ff6d'],
		[y(box.height - 4) ?? (tall ? middle + spread + 'px' : 'calc(100% - 4px)'), '#4600ff']
	]) {
		const dot = document.createElement('span');
		dot.dataset.probe = 'true';
		dot.style.cssText =
			'display:block;position:absolute;z-index:2147483647;pointer-events:none;left:' +
			left +
			';transform:translate(-50%,-50%);width:10px;height:' +
			// Well inside a tall card a hairline across it (the time now) takes too little to matter.
			(tall ? '12px' : 'min(6px,18%)') +
			';top:' +
			top +
			';background:' +
			color;
		target.appendChild(dot);
	}
	await new Promise((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
	);
}
export function erase(s: string) {
	const control = document.querySelector<HTMLElement>(s)!;
	const target = control.tagName === 'INPUT' ? control.parentElement! : control;
	target.querySelectorAll('[data-probe]').forEach((n) => n.remove());
	target.style.cssText = target.dataset.originalStyle!;
	delete target.dataset.originalStyle;
}
