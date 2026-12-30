/** The targets of `browser-support.json` the names below were measured for. */
export const MEASURED_FOR = ['chrome91', 'edge91', 'firefox115', 'safari15.5'];

/**
 * Every CSS property all of those browsers know, without a prefix. Asked of the browsers themselves
 * (Chrome 91, Firefox 115, and a WebKit of May 2022 less the few properties Safari 15.5 did not have
 * yet): the names in `document.body.style` for which `CSS.supports(name, 'inherit')` holds. To be
 * measured again when a target changes.
 */
export const KNOWN_PROPERTIES: ReadonlySet<string> = new Set(
	`
	align-content align-items align-self all animation animation-delay animation-direction
	animation-duration animation-fill-mode animation-iteration-count animation-name
	animation-play-state animation-timing-function appearance aspect-ratio backface-visibility
	background background-attachment background-blend-mode background-clip background-color
	background-image background-origin background-position background-position-x
	background-position-y background-repeat background-size block-size border border-block
	border-block-color border-block-end border-block-end-color border-block-end-style
	border-block-end-width border-block-start border-block-start-color border-block-start-style
	border-block-start-width border-block-style border-block-width border-bottom
	border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style
	border-bottom-width border-collapse border-color border-end-end-radius border-end-start-radius
	border-image border-image-outset border-image-repeat border-image-slice border-image-source
	border-image-width border-inline border-inline-color border-inline-end border-inline-end-color
	border-inline-end-style border-inline-end-width border-inline-start border-inline-start-color
	border-inline-start-style border-inline-start-width border-inline-style border-inline-width
	border-left border-left-color border-left-style border-left-width border-radius border-right
	border-right-color border-right-style border-right-width border-spacing border-start-end-radius
	border-start-start-radius border-style border-top border-top-color border-top-left-radius
	border-top-right-radius border-top-style border-top-width border-width bottom box-shadow
	box-sizing break-after break-before break-inside caption-side caret-color clear clip clip-path
	clip-rule color color-interpolation color-interpolation-filters color-scheme column-count
	column-fill column-gap column-rule column-rule-color column-rule-style column-rule-width
	column-span column-width columns contain content counter-increment counter-reset cursor cx cy
	direction display dominant-baseline empty-cells fill fill-opacity fill-rule filter flex
	flex-basis flex-direction flex-flow flex-grow flex-shrink flex-wrap float flood-color
	flood-opacity font font-family font-feature-settings font-kerning font-optical-sizing font-size
	font-stretch font-style font-variant font-variant-caps font-variant-east-asian
	font-variant-ligatures font-variant-numeric font-variation-settings font-weight gap grid
	grid-area grid-auto-columns grid-auto-flow grid-auto-rows grid-column grid-column-end
	grid-column-gap grid-column-start grid-gap grid-row grid-row-end grid-row-gap grid-row-start
	grid-template grid-template-areas grid-template-columns grid-template-rows height
	image-orientation image-rendering inline-size inset inset-block inset-block-end
	inset-block-start inset-inline inset-inline-end inset-inline-start isolation justify-content
	justify-items justify-self left letter-spacing lighting-color line-break line-height list-style
	list-style-image list-style-position list-style-type margin margin-block margin-block-end
	margin-block-start margin-bottom margin-inline margin-inline-end margin-inline-start
	margin-left margin-right margin-top marker marker-end marker-mid marker-start mask mask-type
	max-block-size max-height max-inline-size max-width min-block-size min-height min-inline-size
	min-width mix-blend-mode object-fit object-position offset-path opacity order outline
	outline-color outline-offset outline-style outline-width overflow overflow-wrap overflow-x
	overflow-y padding padding-block padding-block-end padding-block-start padding-bottom
	padding-inline padding-inline-end padding-inline-start padding-left padding-right padding-top
	page page-break-after page-break-before page-break-inside paint-order perspective
	perspective-origin place-content place-items place-self pointer-events position quotes r right
	row-gap scroll-behavior scroll-margin scroll-margin-block scroll-margin-block-end
	scroll-margin-block-start scroll-margin-bottom scroll-margin-inline scroll-margin-inline-end
	scroll-margin-inline-start scroll-margin-left scroll-margin-right scroll-margin-top
	scroll-padding scroll-padding-block scroll-padding-block-end scroll-padding-block-start
	scroll-padding-bottom scroll-padding-inline scroll-padding-inline-end
	scroll-padding-inline-start scroll-padding-left scroll-padding-right scroll-padding-top
	scroll-snap-align scroll-snap-stop scroll-snap-type shape-image-threshold shape-margin
	shape-outside shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset
	stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width tab-size
	table-layout text-align text-anchor text-combine-upright text-decoration text-decoration-color
	text-decoration-line text-decoration-skip-ink text-decoration-style text-decoration-thickness
	text-indent text-orientation text-overflow text-rendering text-shadow text-transform
	text-underline-offset text-underline-position top touch-action transform transform-box
	transform-origin transform-style transition transition-delay transition-duration
	transition-property transition-timing-function unicode-bidi vector-effect vertical-align
	visibility white-space width will-change word-break word-spacing word-wrap writing-mode x y
	z-index
	`
		.trim()
		.split(/\s+/)
);
