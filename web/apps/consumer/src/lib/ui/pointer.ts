/** What app.html says the page is used by, as the styles read it: see `data-pointer` there. */
const usedBy = (): string | undefined =>
	typeof document === 'undefined' ? undefined : document.documentElement?.dataset?.pointer;

/** Whether the page is used by finger, as far as the browser can be believed. */
export const byFinger = (): boolean => usedBy() === 'coarse';

/** Whether it is used with a mouse. Neither holds where there is no pointer at all. */
export const byMouse = (): boolean => usedBy() === 'fine';
