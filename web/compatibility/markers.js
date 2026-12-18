export async function paint(s) {
	const control = document.querySelector(s);
	const target = control.tagName === 'INPUT' ? control.parentElement : control;
	target.dataset.originalStyle = target.style.cssText;
	if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
	for (const [top, color] of [
		['4px', '#ff00a5'],
		['50%', '#00ff6d'],
		['calc(100% - 4px)', '#4600ff']
	]) {
		const dot = document.createElement('span');
		dot.dataset.probe = 'true';
		dot.style.cssText =
			'display:block;position:absolute;z-index:2147483647;pointer-events:none;left:50%;transform:translate(-50%,-50%);width:10px;height:min(6px,18%);top:' +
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
