/** What stands where in each `ListRow` of a rendered list. */
export interface RowParts {
	title: string;
	description: string;
	/** What is at the end of the row, before its arrow. */
	end: string;
	/** The row's own arrow, and those drawn into what stands at its end. */
	arrows: { own: number; drawn: number };
}

const text = (html: string) =>
	html
		.replaceAll(/<!--[^]*?-->/g, '')
		.replaceAll(/<[^>]*>/g, '')
		.replaceAll(/\s+/g, ' ')
		.trim();

/** The inside of the first `<span class="name …">`, whatever spans it holds. */
function inside(html: string, name: string): string {
	const start = new RegExp(`<span class="${name}[ "][^>]*>`).exec(html);
	if (!start) return '';
	const from = start.index + start[0].length;
	let depth = 1;
	for (const tag of html.slice(from).matchAll(/<(\/?)span\b/g)) {
		depth += tag[1] ? -1 : 1;
		if (depth === 0) return html.slice(from, from + tag.index);
	}
	return html.slice(from);
}

const arrows = (html: string) => html.match(/<span class="chevron[ "]/g)?.length ?? 0;

export function rowParts(html: string): RowParts[] {
	return html
		.split(/<li class="row[ "]/)
		.slice(1)
		.map((row) => {
			const end = inside(row, 'trailing');
			return {
				title: text(inside(row, 'title')),
				description: text(inside(row, 'description')),
				end: text(end),
				arrows: { own: arrows(row) - arrows(end), drawn: arrows(end) }
			};
		});
}
