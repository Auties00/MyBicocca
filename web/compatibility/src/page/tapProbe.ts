/** Experiment: a sign-in's dialog on a page of the suite's own, and the fields emptied between two rounds. */
export function tapProbe(what: 'dialog' | 'reset'): string {
	if (what === 'dialog') {
		const dialog = document.createElement('dialog');
		if (!document.querySelector('meta[name=viewport]')) document.head.append(Object.assign(document.createElement('meta'), { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
		dialog.style.cssText = 'width:260px;padding:8px;margin:8px auto;box-sizing:border-box';
		dialog.innerHTML =
			'<label style="display:block">Uno<input name="username" style="display:block;width:100%;height:36px;box-sizing:border-box;font-size:16px;margin:0 0 24px"></label>' +
			'<label style="display:block">Due<input name="password" type="password" style="display:block;width:100%;height:36px;box-sizing:border-box;font-size:16px;margin:0"></label>';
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
