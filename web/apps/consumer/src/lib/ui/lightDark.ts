/*
 * Chrome before 123, Firefox before 120 and Safari before 17.5 have no light-dark(). The build
 * writes the stylesheets' as two custom properties the colour scheme switches; a colour set from
 * script is written the same way there, or it would not draw at all.
 */
const supported = typeof CSS === 'undefined' || CSS.supports('color', 'light-dark(red, red)');

/** `light-dark(light, dark)`, or the form the build gives it where the browser lacks it. */
export function lightDark(light: string, dark: string): string {
	return supported
		? `light-dark(${light}, ${dark})`
		: `var(--lightningcss-light, ${light}) var(--lightningcss-dark, ${dark})`;
}
