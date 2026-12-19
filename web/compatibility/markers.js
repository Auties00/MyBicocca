export async function paint(s) {
	const control = document.querySelector(s);
	const target = control.tagName === 'INPUT' ? control.parentElement : control;
	target.dataset.originalStyle = target.style.cssText;
	if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
	// A field holds no marks of its own: they go in its parent, over the field's own box, which in a
	// tall parent is not the parent's middle.
	const box = control.getBoundingClientRect(),
		around = target.getBoundingClientRect();
	const field = control !== target;
	const y = (offset) =>
		field ? box.top - around.top - target.clientTop + target.scrollTop + offset + 'px' : null;
	const left = field
		? box.left - around.left - target.clientLeft + target.scrollLeft + box.width / 2 + 'px'
		: '50%';
	// A tall control (an event's card) is pressed around its middle, as inspectPage checks it.
	const tall = !field && box.height > 88;
	for (const [top, color] of [
		[y(4) ?? (tall ? 'calc(50% - 22px)' : '4px'), '#ff00a5'],
		[y(box.height / 2) ?? '50%', '#00ff6d'],
		[y(box.height - 4) ?? (tall ? 'calc(50% + 22px)' : 'calc(100% - 4px)'), '#4600ff']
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
export function erase(s) {
	const control = document.querySelector(s);
	const target = control.tagName === 'INPUT' ? control.parentElement : control;
	target.querySelectorAll('[data-probe]').forEach((n) => n.remove());
	target.style.cssText = target.dataset.originalStyle;
	delete target.dataset.originalStyle;
}
