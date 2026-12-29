/**
 * How many lines a ListRow's description may take: all of it where the row's control is a switch, a
 * checkbox or a radio. Nothing opens there and nowhere else says it: it is what a person agrees to,
 * so no text size or spacing may cut it (WCAG 2.2, 1.4.12). One line in a dense list, else `lines`.
 */
export function descriptionLines(row: {
	control: boolean;
	dense: boolean;
	lines: 1 | 2 | 3;
}): 1 | 2 | 3 | 'none' {
	if (row.control) return 'none';
	return row.dense ? 1 : row.lines;
}

/**
 * How many lines a ListRow's title may take: all of it where the row's control is a switch, a checkbox
 * or a radio, for the same reason as `descriptionLines` (it names what is ticked); one line in a dense
 * list; else `titleLines`, where `all` shows it whole. Rows that open something keep their clamp.
 */
export function titleLines(row: {
	control: boolean;
	dense: boolean;
	titleLines: 1 | 2 | 3 | 'all';
}): 1 | 2 | 3 | 'none' {
	if (row.control) return 'none';
	if (row.dense) return 1;
	return row.titleLines === 'all' ? 'none' : row.titleLines;
}
