import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readXml } from './xml.ts';

test('elements in their places, self-closed or not, names as they are written', () => {
	assert.deepEqual(readXml('<?xml version="1.0"?>\n<hierarchy rotation="0"><a.B x="1"><C/></a.B><!-- <d/> --><e></e></hierarchy>'), [
		{
			name: 'hierarchy',
			attributes: { rotation: '0' },
			children: [
				{ name: 'a.B', attributes: { x: '1' }, children: [{ name: 'C', attributes: {}, children: [] }] },
				{ name: 'e', attributes: {}, children: [] }
			]
		}
	]);
});

test("an attribute's text as it reads", () => {
	const read = (written: string) => readXml(`<a t=${written}/>`)[0].attributes.t;
	for (const [written, text] of [
		['"Uno&#10;due &#8217; &#x1F512; &quot;tre&quot; &amp;#10;"', 'Uno\ndue \u2019 \u{1F512} "tre" &#10;'],
		['"Impostazioni > Schermo"', 'Impostazioni > Schermo'],
		[`'schermo da 5" nuovo'`, 'schermo da 5" nuovo'],
		// An emoji as its two halves.
		['"Ciao &#55357;&#56832;!"', 'Ciao \u{1F600}!'],
		['"Ciao &#xD83D;&#xde00;!"', 'Ciao \u{1F600}!'],
		// And right after another character by number.
		['"&#10084;&#55357;&#56832;"', '\u2764\u{1F600}'],
		['"&#x2764;&#xD83D;&#xDE00;"', '\u2764\u{1F600}'],
		// Just outside the halves.
		['"&#55295;&#57344;&#xd7ff;&#xE000;"', '\ud7ff\ue000\ud7ff\ue000']
	])
		assert.equal(read(written), text, written);
});

test('a document cut short gives what it holds up to there', () => {
	assert.deepEqual(readXml('<a><b x="1"><c/><d y="'), [{ name: 'a', attributes: {}, children: [{ name: 'b', attributes: { x: '1' }, children: [{ name: 'c', attributes: {}, children: [] }] }] }]);
});
