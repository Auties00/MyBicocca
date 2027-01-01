import { describe, expect, test } from 'vitest';
import { imageAt, readHtml, readText, whyNot, writeHtml, writeText } from '../src/html.ts';
import { MAX_ANNOUNCEMENT, MAX_ANNOUNCEMENT_IMAGES } from '../src/protocol.ts';

const SHA = 'ab'.repeat(32);
const IMAGE = `https://lab-api.example.org/announcement/images/${SHA}`;
const ours = (src: string) => (imageAt(src) ? src : null);
const clean = (html: string) => writeHtml(readHtml(html, ours));
const plain = (html: string) => writeText(readHtml(html, ours));
const img = (alt = 'A map') => `<img src="${IMAGE}" alt="${alt}" width="800" height="600">`;

describe('what stays', () => {
	test('everything an announcement may hold comes back as it was', () => {
		const all =
			'<h3>Lifts</h3><p>One is <strong>broken</strong>, <em>not</em> <u>two</u>.<br>Sorry.</p>' +
			'<ul><li>A</li><li>B &amp; <a href="https://example.org/?a=1&amp;b=2">C &lt;3</a></li></ul>' +
			`<ol><li><strong><em>1</em></strong></li></ol>${img('A &quot;map&quot;')}` +
			'<p><a href="mailto:ada@example.org">Write</a></p>';
		expect(clean(all)).toBe(all);
	});

	test('what browsers and documents write for the same is understood', () => {
		for (const [written, read] of [
			['just text', '<p>just text</p>'],
			['<div>a</div><div><br></div><div>b&nbsp;</div>', '<p>a</p><p>b</p>'],
			['<b>a</b><i>b</i><ins>c</ins>', '<p><strong>a</strong><em>b</em><u>c</u></p>'],
			['<h1>a</h1><h5><b>b</b></h5>', '<h3>a</h3><h3>b</h3>'],
			['<p>a<br><br>b<br></p>', '<p>a</p><p>b</p>'],
			['<p> a \n b </p>\n\n<p>\u200b</p>', '<p>a b</p>'],
			['<b style="font-weight:normal"><p>a</p></b>', '<p>a</p>'],
			[
				'<span style="font-weight:700;font-style:italic">a</span><span style="text-decoration:underline">b</span>',
				'<p><strong><em>a</em></strong><u>b</u></p>'
			],
			['<ul><li><p>a</p><p>b</p></li><li></li></ul>', '<ul><li>a<br>b</li></ul>'],
			['<ul><li>a<ul><li>b</li></ul></li></ul>c', '<ul><li>a</li><li>b</li></ul><p>c</p>'],
			['<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>', '<p>a b</p><p>c</p>'],
			[
				'<a href="https://a.example"><b>a</b>b</a>',
				'<p><a href="https://a.example/"><strong>a</strong>b</a></p>'
			]
		])
			expect(clean(written)).toBe(read);
	});

	test('images stand between the paragraphs, and after a list that they are in', () => {
		expect(clean(`<p>a${img()}b</p>`)).toBe(`<p>a</p>${img()}<p>b</p>`);
		expect(clean(`<ol><li>a${img()}</li><li>b</li></ol>`)).toBe(
			`<ol><li>a</li><li>b</li></ol>${img()}`
		);
	});
});

describe('what goes', () => {
	test('nothing that runs, loads or styles gets through, however it is written', () => {
		for (const [written, read] of [
			['<script>alert(1)</script>a', '<p>a</p>'],
			['<SCRIPT src=//evil.example></SCRIPT >a', '<p>a</p>'],
			['<style>p{color:red}</style><p style="color:red" class="x" id="y">a</p>', '<p>a</p>'],
			['<p onclick="alert(1)">a</p>', '<p>a</p>'],
			['<a href="javascript:alert(1)">a</a>', '<p>a</p>'],
			['<a href=" java\nscript:alert(1)">a</a>', '<p>a</p>'],
			['<a href="data:text/html,x">a</a><a href="/x">b</a>', '<p>ab</p>'],
			[
				'<iframe src="https://evil.example">x</iframe><svg onload=alert(1)><p>x</p></svg>a',
				'<p>a</p>'
			],
			['<!-- <p>x</p> --><p>a</p><!-- open <p>b</p>', '<p>a</p>'],
			['<img src=x onerror=alert(1)>a', '<p>a</p>'],
			['&lt;script&gt;alert(1)&lt;/script&gt;', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'],
			['<<b>a</b>', '<p>&lt;<strong>a</strong></p>'],
			['a < b', '<p>a &lt; b</p>'],
			['<p>a</p><script>b', '<p>a</p>']
		])
			expect(clean(written)).toBe(read);
	});

	test('an address never ends its quotes', () => {
		const html = clean(
			`<a href='https://a.example/"onmouseover="alert(1)'>a</a>${img('" onload="x')}`
		);
		expect(html).toContain('href="https://a.example/%22onmouseover=%22alert(1)"');
		expect(clean(`<img src="${IMAGE}" alt='"><script>' width=8 height=6>`)).toBe(
			`<img src="${IMAGE}" alt="&quot;&gt;&lt;script&gt;" width="8" height="6">`
		);
	});

	test('only our own images with a size stay', () => {
		for (const wrong of [
			'https://evil.example/pixel.gif',
			`https://lab-api.example.org/lab/api/pictures/${SHA}`,
			`${IMAGE}?who=ada`,
			`javascript:/${IMAGE}`
		])
			expect(clean(`<img src="${wrong}" alt="a" width="1" height="1">`)).toBe('');
		expect(clean(`<img src="${IMAGE}" alt="a">`)).toBe('');
		expect(clean(`<img src="${IMAGE}" alt="a" width="-1" height="0">`)).toBe('');
	});

	test('cleaning twice changes nothing more, whatever it was', () => {
		const parts = [
			'<p>',
			'</p>',
			'<b>',
			'</b>',
			'<ul>',
			'<li>',
			'</ul>',
			'<br>',
			' a ',
			'&lt;',
			'<',
			'"'
		];
		parts.push(
			'<h2>',
			'</h2>',
			'<a href="https://a.example">',
			'</a>',
			'<div>',
			'</div>',
			img(),
			'&amp;lt;'
		);
		let seed = 1;
		const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
		for (let i = 0; i < 2000; i++) {
			const html = Array.from({ length: 12 }, () => parts[Math.floor(next() * parts.length)]).join(
				''
			);
			const once = clean(html);
			expect(clean(once)).toBe(once);
		}
	});

	test('a very long one that never closes anything is read at once', () => {
		const started = Date.now();
		for (const piece of [
			'<a href="',
			'<b ',
			'<!--',
			"<p '",
			'<ul><li>',
			'&#',
			'<',
			'<b>x',
			'x<br>'
		])
			clean(piece.repeat(20_000));
		const name = 'a'.repeat(100_000);
		for (const long of [`<${name}`, `<b ${name}>`, `&${name}`]) clean(long);
		expect(Date.now() - started).toBeLessThan(2000);
	});
});

describe('as plain text', () => {
	test('lists keep their marks, and links tell where they lead', () => {
		expect(
			plain(
				'<h3>Exams</h3><p>Book <b>now</b>:<br>it ends.</p><ul><li>a</li><li>b</li></ul><ol><li>c</li><li>d</li></ol>' +
					'<p><a href="https://a.example/x">Here</a>, <a href="https://a.example/">a.example</a> or ' +
					`<a href="mailto:ada@example.org">Ada</a></p>${img()}`
			)
		).toBe(
			'Exams\n\nBook now:\nit ends.\n\n• a\n• b\n\n1. c\n2. d\n\n' +
				'Here (https://a.example/x), a.example or Ada (ada@example.org)'
		);
	});

	test('one with only images says what is on them', () => {
		expect(plain(img('The new entrance') + img('A map'))).toBe('The new entrance\n\nA map');
	});

	test('an older announcement keeps its lines and is never taken for HTML', () => {
		expect(writeHtml(readText('a <b>\nb\n \nc'))).toBe('<p>a &lt;b&gt;<br>b</p><p>c</p>');
		expect(readText(' \n ')).toEqual([]);
	});
});

test('what is empty, too long or not described is not shown to anyone', () => {
	const why = (html: string) => whyNot(readHtml(html, ours));
	expect(why('<p> </p>')).toBe('a text is needed');
	expect(why(`<p>${'x'.repeat(MAX_ANNOUNCEMENT)}</p>`)).toBeNull();
	expect(why(`<p>${'x'.repeat(MAX_ANNOUNCEMENT)}</p><p>x</p>`)).toMatch(/more than 5000 letters/);
	expect(why(`<p>a</p>${img('')}`)).toBe('every image needs a description');
	expect(why(img('x'.repeat(301)))).toMatch(/more than 300/);
	expect(why(img())).toBeNull();
	expect(why(img().repeat(MAX_ANNOUNCEMENT_IMAGES + 1))).toMatch(/more than 10 images/);
});
