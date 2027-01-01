/** Experiment: a sign-in's dialog on a page of the suite's own, and the fields emptied between two rounds. */
export function tapProbe(what: 'dialog' | 'reset'): string {
	if (what === 'dialog') {
		const dialog = document.createElement('dialog');
		if (!document.querySelector('meta[name=viewport]')) document.head.append(Object.assign(document.createElement('meta'), { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
		dialog.style.cssText = 'width:390px;max-width:90vw;max-height:calc(100dvh - 32px);padding:0;display:flex;flex-direction:column;overflow:hidden';
		dialog.innerHTML =
			'<h2 style="margin:16px">Prova</h2><div style="overflow:auto;padding:0 16px"><label>Uno<input name="username" style="display:block;width:100%;height:44px;font-size:16px;margin:8px 0 16px"></label>' +
			'<label>Due<input name="password" type="password" style="display:block;width:100%;height:44px;font-size:16px;margin:8px 0 16px"></label><p>Testo sotto i campi</p></div><p style="margin:16px"><button>Avanti</button></p>';
		document.body.replaceChildren(dialog);
		document.documentElement.style.cssText = 'height:100%;overflow:hidden';
		document.body.style.cssText = 'height:100%;margin:0;overflow:hidden';
		dialog.showModal();
		dialog.tabIndex = -1;
		dialog.focus();
	} else {
		for (const field of document.querySelectorAll<HTMLInputElement>('dialog input')) {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '');
			field.dispatchEvent(new Event('input', { bubbles: true }));
			field.blur();
		}
	}
	return `${innerHeight} high`;
}
