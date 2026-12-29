import { createSubscriber } from 'svelte/reactivity';

const changed = createSubscriber((update) => {
	addEventListener('mybicocca:textsize', update);
	return () => removeEventListener('mybicocca:textsize', update);
});

/**
 * How large 1rem of text is drawn, over 16 px, whoever enlarged it (`--text-scale`, app.html). Read in
 * an effect or a derived, it follows a change of the text size with the page open.
 */
export function textScale(): number {
	changed();
	const said = getComputedStyle(document.documentElement).getPropertyValue('--text-scale');
	return parseFloat(said) || 1;
}
