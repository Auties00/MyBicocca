// XML a device gives of its screen: Android's accessibility tree, XCUITest's page source.
import { Parser } from 'htmlparser2';

export interface XmlElement {
	readonly name: string;
	/** As they read: entities decoded, characters by number too. */
	readonly attributes: Readonly<Record<string, string>>;
	readonly children: readonly XmlElement[];
}

/**
 * A half of a character outside the first 65,536 (an emoji), written as a number, is no XML character; a Java writer may
 * write it all the same, one half after the other. Each becomes itself, and two side by side are the character again.
 */
const halves = (xml: string) =>
	xml.replace(/&#(?:x(d[89a-f][\da-f]{2})|(5[5-7]\d{3}));/gi, (written, hex?: string, decimal?: string) => {
		const half = hex ? Number.parseInt(hex, 16) : Number(decimal);
		return half >= 0xd800 && half <= 0xdfff ? String.fromCharCode(half) : written;
	});

/** The document's outermost elements. A document cut short gives what it holds up to there. */
export function readXml(xml: string): readonly XmlElement[] {
	const top: XmlElement[] = [];
	const open: XmlElement[][] = [top];
	const parser = new Parser(
		{
			onopentag(name, attributes) {
				const children: XmlElement[] = [];
				open.at(-1)?.push({ name, attributes, children });
				open.push(children);
			},
			onclosetag: () => void open.pop()
		},
		{ xmlMode: true }
	);
	parser.end(halves(xml));
	return top;
}
