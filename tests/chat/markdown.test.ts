import { describe, expect, it } from 'vitest';
import {
	parseInline,
	parseMarkdown,
	readsAsNumber,
	safeHref,
	type InlineNode,
	type MarkdownBlock
} from '$lib/chat/markdown';

const text = (value: string): InlineNode => ({ type: 'text', text: value });
const link = (href: string, ...children: InlineNode[]): InlineNode => ({
	type: 'link',
	href,
	children
});

const plain = (nodes: InlineNode[]): string =>
	nodes
		.map((node) => {
			if (node.type === 'text' || node.type === 'code') return node.text;
			if (node.type === 'br') return '\n';
			return plain(node.children);
		})
		.join('');

describe('safeHref', () => {
	it('accepts http and https addresses', () => {
		expect(safeHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
		expect(safeHref(' HTTP://Example.com ')).toBe('http://example.com/');
	});

	it.each([
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		'data:text/html,hi',
		'mailto:a@b.ch',
		'ftp://example.com',
		'//example.com',
		'/relative',
		'https://',
		'https://exa mple.com',
		'https://example.com/\u0000',
		'https:javascript:alert(1)',
		''
	])('refuses %j', (address) => {
		expect(safeHref(address)).toBeNull();
	});
});

describe('readsAsNumber', () => {
	it('reads numbers with signs, units and separators', () => {
		for (const cell of ["1'250", '34 g', '-3.5 %', '~12', '≈ 3', '<1', '+4', '−2']) {
			expect(readsAsNumber(cell)).toBe(true);
		}
	});

	it('refuses words and empty cells', () => {
		for (const cell of ['', 'n/a', 'Haferflocken', '-', 'g 34']) {
			expect(readsAsNumber(cell)).toBe(false);
		}
	});
});

describe('parseInline', () => {
	it('keeps plain text', () => {
		expect(parseInline('Haferflocken mit Milch')).toEqual([text('Haferflocken mit Milch')]);
	});

	it('reads strong, emphasis and strikethrough', () => {
		expect(parseInline('a **b** c *d* e ~~f~~ g _h_')).toEqual([
			text('a '),
			{ type: 'strong', children: [text('b')] },
			text(' c '),
			{ type: 'em', children: [text('d')] },
			text(' e '),
			{ type: 'del', children: [text('f')] },
			text(' g '),
			{ type: 'em', children: [text('h')] }
		]);
	});

	it('reads triple markers as strong emphasis and nests styles', () => {
		expect(parseInline('***x***')).toEqual([
			{ type: 'strong', children: [{ type: 'em', children: [text('x')] }] }
		]);
		expect(parseInline('**a *b* c**')).toEqual([
			{
				type: 'strong',
				children: [text('a '), { type: 'em', children: [text('b')] }, text(' c')]
			}
		]);
	});

	it('leaves unmatched and spaced markers alone', () => {
		expect(plain(parseInline('5 * 3 * 2'))).toBe('5 * 3 * 2');
		expect(plain(parseInline('**offen'))).toBe('**offen');
		expect(plain(parseInline('a ~5 min~ b'))).toBe('a ~5 min~ b');
		expect(plain(parseInline('x ** y'))).toBe('x ** y');
	});

	it('falls back to a shorter marker when the closer is shorter', () => {
		expect(parseInline('**foo*')).toEqual([text('*'), { type: 'em', children: [text('foo')] }]);
	});

	it('does not read underscores inside words as emphasis', () => {
		expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')]);
		expect(parseInline('a_b_ c')).toEqual([text('a_b_ c')]);
	});

	it('reads code spans literally', () => {
		expect(parseInline('use `a*b*` and ``x ` y``')).toEqual([
			text('use '),
			{ type: 'code', text: 'a*b*' },
			text(' and '),
			{ type: 'code', text: 'x ` y' }
		]);
		expect(parseInline('` a `')).toEqual([{ type: 'code', text: 'a' }]);
		expect(parseInline('a `open')).toEqual([text('a `open')]);
	});

	it('does not close an emphasis inside a code span', () => {
		expect(parseInline('*a `*` b*')).toEqual([
			{ type: 'em', children: [text('a '), { type: 'code', text: '*' }, text(' b')] }
		]);
	});

	it('honours backslash escapes', () => {
		expect(parseInline('\\*not\\* \\[x\\] a\\b')).toEqual([text('*not* [x] a\\b')]);
	});

	it('turns line ends into breaks and drops trailing spaces', () => {
		expect(parseInline('a  \n  b\\\nc')).toEqual([
			text('a'),
			{ type: 'br' },
			text('b'),
			{ type: 'br' },
			text('c')
		]);
	});

	it('reads written links and keeps their label styles', () => {
		expect(parseInline('see [the **docs**](https://example.com/a_(b) "Title") now')).toEqual([
			text('see '),
			link('https://example.com/a_(b)', text('the '), { type: 'strong', children: [text('docs')] }),
			text(' now')
		]);
		expect(parseInline('[x](<https://example.com/a b>)')).toEqual([text('x')]);
		expect(parseInline('[x]( https://example.com )')).toEqual([
			link('https://example.com/', text('x'))
		]);
	});

	it('shows the label of a link with an unsafe address without linking it', () => {
		expect(parseInline('[click](javascript:alert(1))')).toEqual([text('click')]);
		expect(parseInline('[mail](mailto:a@b.ch) [rel](/x)')).toEqual([
			text('mail'),
			text(' '),
			text('rel')
		]);
	});

	it('leaves brackets that are no link as text', () => {
		expect(plain(parseInline('[a] and [b](c'))).toBe('[a] and [b](c');
		expect(plain(parseInline('[a](https://x.ch "open'))).toBe('[a](https://x.ch "open');
	});

	it('does not nest links', () => {
		const nodes = parseInline('[a https://inner.com b](https://outer.com)');
		expect(nodes).toEqual([link('https://outer.com/', text('a https://inner.com b'))]);
	});

	it('shows an image as a link to it, labelled with its description', () => {
		expect(parseInline('![A cat](https://example.com/cat.png)')).toEqual([
			link('https://example.com/cat.png', text('A cat'))
		]);
		expect(parseInline('![](https://example.com/cat.png)')).toEqual([
			link('https://example.com/cat.png', text('https://example.com/cat.png'))
		]);
		expect(parseInline('![A cat](javascript:alert(1))')).toEqual([text('A cat')]);
	});

	it('reads autolinks and refuses unsafe ones', () => {
		expect(parseInline('<https://example.com/x>')).toEqual([
			link('https://example.com/x', text('https://example.com/x'))
		]);
		expect(plain(parseInline('<javascript:alert(1)> <b>'))).toBe('<javascript:alert(1)> <b>');
	});

	it('links bare web addresses without their trailing punctuation', () => {
		expect(parseInline('Siehe https://example.com/a. Oder www.example.ch, ok')).toEqual([
			text('Siehe '),
			link('https://example.com/a', text('https://example.com/a')),
			text('. Oder '),
			link('https://www.example.ch/', text('www.example.ch')),
			text(', ok')
		]);
	});

	it('keeps a balanced closing parenthesis inside a bare address and drops an unbalanced one', () => {
		expect(parseInline('(https://de.wikipedia.org/wiki/Brot_(Lebensmittel))')).toEqual([
			text('('),
			link(
				'https://de.wikipedia.org/wiki/Brot_(Lebensmittel)',
				text('https://de.wikipedia.org/wiki/Brot_(Lebensmittel)')
			),
			text(')')
		]);
	});

	it('does not link addresses glued to words or paths', () => {
		expect(plain(parseInline('abchttps://example.com'))).toBe('abchttps://example.com');
		expect(parseInline('abchttps://example.com')).toEqual([text('abchttps://example.com')]);
		expect(parseInline('a@www.example.com')).toEqual([text('a@www.example.com')]);
	});

	it('does not link a bare scheme', () => {
		expect(parseInline('see https:// later')).toEqual([text('see https:// later')]);
	});

	it('links an address inside emphasis without the closing marker', () => {
		expect(parseInline('*https://example.com*')).toEqual([
			{ type: 'em', children: [link('https://example.com/', text('https://example.com'))] }
		]);
	});

	it('stops nesting at a fixed depth instead of recursing without end', () => {
		let source = 'x';
		for (let i = 0; i < 12; i++) source = `*${source}*`;
		expect(plain(parseInline(source))).toContain('x');
	});

	it('reads escaped brackets and code spans inside a link label', () => {
		expect(parseInline('[a\\]b](https://example.com)')).toEqual([
			link('https://example.com/', text('a]b'))
		]);
		expect(parseInline('[`x]`y](https://example.com)')).toEqual([
			link('https://example.com/', { type: 'code', text: 'x]' }, text('y'))
		]);
	});

	it('unescapes an escaped parenthesis in a link address', () => {
		expect(parseInline('[a](https://example.com/a\\)b)')).toEqual([
			link('https://example.com/a)b', text('a'))
		]);
	});

	it('keeps an escaped marker inside emphasis as text', () => {
		expect(parseInline('*a \\* b*')).toEqual([{ type: 'em', children: [text('a * b')] }]);
		expect(parseInline('**bold \\** still**')).toEqual([
			{ type: 'strong', children: [text('bold ** still')] }
		]);
	});

	it('leaves an unclosed bracket as text', () => {
		expect(parseInline('[open')).toEqual([text('[open')]);
	});

	it('never produces markup from HTML-looking text', () => {
		const nodes = parseInline('<script>alert(1)</script> <img src=x onerror=alert(1)>');
		expect(nodes.every((node) => node.type === 'text')).toBe(true);
		expect(plain(nodes)).toBe('<script>alert(1)</script> <img src=x onerror=alert(1)>');
	});
});

const types = (blocks: MarkdownBlock[]): string[] => blocks.map((block) => block.type);

describe('parseMarkdown blocks', () => {
	it('splits paragraphs at blank lines and keeps single line breaks', () => {
		const blocks = parseMarkdown('Eins\nZwei\n\nDrei');
		expect(types(blocks)).toEqual(['paragraph', 'paragraph']);
		expect(blocks[0]).toEqual({
			type: 'paragraph',
			inline: [text('Eins'), { type: 'br' }, text('Zwei')]
		});
	});

	it('reads headings of every level and closing hashes', () => {
		const blocks = parseMarkdown('# A\n## B ##\n###### F\n####### G\n#tag\n#');
		expect(blocks.slice(0, 3)).toEqual([
			{ type: 'heading', level: 1, inline: [text('A')] },
			{ type: 'heading', level: 2, inline: [text('B')] },
			{ type: 'heading', level: 6, inline: [text('F')] }
		]);
		expect(blocks[3]).toMatchObject({ type: 'paragraph' });
		expect(blocks[4]).toEqual({ type: 'heading', level: 1, inline: [] });
	});

	it('reads rules, also written with spaces', () => {
		expect(types(parseMarkdown('---\n\n* * *\n___'))).toEqual(['rule', 'rule', 'rule']);
		expect(types(parseMarkdown('--\n'))).toEqual(['paragraph']);
	});

	it('reads fenced code with its lines kept and an unclosed fence', () => {
		expect(parseMarkdown('Vor\n```ts\nconst a = 1;\n  indented\n```\nNach')).toEqual([
			{ type: 'paragraph', inline: [text('Vor')] },
			{ type: 'code', text: 'const a = 1;\n  indented' },
			{ type: 'paragraph', inline: [text('Nach')] }
		]);
		expect(parseMarkdown('```\nstreaming **x**')).toEqual([
			{ type: 'code', text: 'streaming **x**' }
		]);
		expect(parseMarkdown('~~~\na\n```\nb\n~~~')).toEqual([{ type: 'code', text: 'a\n```\nb' }]);
	});

	it('reads quotes and what is inside them', () => {
		const [quote] = parseMarkdown('> Hinweis\n> - eins\n> - zwei');
		expect(quote).toMatchObject({ type: 'quote' });
		if (quote.type !== 'quote') throw new Error('not a quote');
		expect(types(quote.blocks)).toEqual(['paragraph', 'list']);
	});

	it('does not read the CR of CRLF into the text', () => {
		expect(parseMarkdown('a\r\n\r\nb\rc')).toEqual([
			{ type: 'paragraph', inline: [text('a')] },
			{ type: 'paragraph', inline: [text('b'), { type: 'br' }, text('c')] }
		]);
	});

	it('returns nothing for blank input', () => {
		expect(parseMarkdown('')).toEqual([]);
		expect(parseMarkdown('\n  \n')).toEqual([]);
	});
});

describe('parseMarkdown lists', () => {
	it('reads bullet lists of every marker', () => {
		const [list] = parseMarkdown('- a\n* b\n+ c');
		expect(list).toMatchObject({ type: 'list', ordered: false });
		if (list.type !== 'list') throw new Error('not a list');
		expect(list.items.map((item) => plain(item.inline))).toEqual(['a', 'b', 'c']);
	});

	it('reads numbered lists from their first number', () => {
		const [list] = parseMarkdown('3. c\n4) d');
		expect(list).toMatchObject({ type: 'list', ordered: true, start: 3 });
		if (list.type !== 'list') throw new Error('not a list');
		expect(list.items).toHaveLength(2);
	});

	it('nests by indentation of any width', () => {
		for (const indent of ['  ', '    ', '\t']) {
			const [list] = parseMarkdown(`- a\n${indent}- b\n${indent}${indent}- c\n- d`);
			if (list.type !== 'list') throw new Error('not a list');
			expect(list.items).toHaveLength(2);
			const [b] = list.items[0].lists;
			expect(plain(b.items[0].inline)).toBe('b');
			expect(plain(b.items[0].lists[0].items[0].inline)).toBe('c');
		}
	});

	it('keeps one list across blank lines between its items', () => {
		const blocks = parseMarkdown('1. a\n\n2. b\n\n3. c');
		expect(blocks).toHaveLength(1);
		expect(blocks[0]).toMatchObject({ type: 'list', start: 1 });
	});

	it('starts a new list when the kind changes, nested or not', () => {
		expect(types(parseMarkdown('- a\n1. b'))).toEqual(['list', 'list']);
		const [list] = parseMarkdown('- a\n  - b\n  1. c\n- d');
		if (list.type !== 'list') throw new Error('not a list');
		expect(list.items[0].lists.map((nested) => nested.ordered)).toEqual([false, true]);
		expect(list.items).toHaveLength(2);
	});

	it('joins an indented continuation line to its item', () => {
		const [list] = parseMarkdown('- a\n  weiter\n- b');
		if (list.type !== 'list') throw new Error('not a list');
		expect(plain(list.items[0].inline)).toBe('a weiter');
	});

	it('ends a list at a paragraph, a heading, code and a quote', () => {
		expect(types(parseMarkdown('- a\ntext'))).toEqual(['list', 'paragraph']);
		expect(types(parseMarkdown('- a\n# h'))).toEqual(['list', 'heading']);
		expect(types(parseMarkdown('- a\n```\nx\n```\n- b'))).toEqual(['list', 'code', 'list']);
		expect(types(parseMarkdown('- a\n> q'))).toEqual(['list', 'quote']);
	});

	it('does not read a hyphen in a word or a number as a list', () => {
		expect(types(parseMarkdown('-5 kcal'))).toEqual(['paragraph']);
		expect(types(parseMarkdown('1234567890. x'))).toEqual(['paragraph']);
	});

	it('pops back out of deeper levels to an outer indentation', () => {
		const [list] = parseMarkdown('  - a\n    - b\n- c');
		if (list.type !== 'list') throw new Error('not a list');
		expect(list.items.map((item) => plain(item.inline))).toEqual(['a', 'c']);
	});
});

describe('parseMarkdown tables', () => {
	const table = `| Lebensmittel | kcal | Notiz |
|:---|---:|:-:|
| Haferflocken | 370 | roh |
| Milch | 64 |`;

	it('reads the header, aligned columns and rows padded to the header', () => {
		const [block] = parseMarkdown(table);
		if (block.type !== 'table') throw new Error('not a table');
		expect(block.header.map(plain)).toEqual(['Lebensmittel', 'kcal', 'Notiz']);
		expect(block.align).toEqual(['left', 'right', 'center']);
		expect(block.rows.map((row) => row.map(plain))).toEqual([
			['Haferflocken', '370', 'roh'],
			['Milch', '64', '']
		]);
		expect(block.numeric).toEqual([false, true, false]);
	});

	it('finds a table right under a text line and keeps the text', () => {
		const blocks = parseMarkdown('Hier die Werte:\n| a | b |\n|---|---|\n| 1 | 2 |\nDanach');
		expect(types(blocks)).toEqual(['paragraph', 'table', 'paragraph']);
	});

	it('reads a table without outer pipes and a table that is still streaming in', () => {
		const [loose] = parseMarkdown('a | b\n--|--\n1 | 2');
		expect(loose).toMatchObject({ type: 'table' });
		const [header] = parseMarkdown('| a | b |\n|---|---|');
		if (header.type !== 'table') throw new Error('not a table');
		expect(header.rows).toEqual([]);
		expect(header.numeric).toEqual([false, false]);
	});

	it('keeps an escaped pipe inside a cell and reads styles in cells', () => {
		const [block] = parseMarkdown('| a \\| b | **c** |\n|---|---|\n| x | y |');
		if (block.type !== 'table') throw new Error('not a table');
		expect(plain(block.header[0])).toBe('a | b');
		expect(block.header[1]).toEqual([{ type: 'strong', children: [text('c')] }]);
	});

	it('is no table without a separator line, and ends at a blank line', () => {
		expect(types(parseMarkdown('| a | b |\n| 1 | 2 |'))).toEqual(['paragraph']);
		expect(types(parseMarkdown('| a |\n|---|\n| 1 |\n\n| b |'))).toEqual(['table', 'paragraph']);
	});
});
