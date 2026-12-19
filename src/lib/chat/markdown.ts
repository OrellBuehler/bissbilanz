export type InlineNode =
	| { type: 'text'; text: string }
	| { type: 'code'; text: string }
	| { type: 'strong'; children: InlineNode[] }
	| { type: 'em'; children: InlineNode[] }
	| { type: 'del'; children: InlineNode[] }
	| { type: 'link'; href: string; children: InlineNode[] }
	| { type: 'br' };

export type TableAlign = 'left' | 'center' | 'right' | null;

export type ListItemNode = { inline: InlineNode[]; lists: ListBlock[] };

export type ListBlock = {
	type: 'list';
	ordered: boolean;
	start: number;
	items: ListItemNode[];
};

export type MarkdownBlock =
	| { type: 'paragraph'; inline: InlineNode[] }
	| { type: 'heading'; level: number; inline: InlineNode[] }
	| ListBlock
	| { type: 'code'; text: string }
	| { type: 'quote'; blocks: MarkdownBlock[] }
	| { type: 'rule' }
	| {
			type: 'table';
			header: InlineNode[][];
			rows: InlineNode[][][];
			align: TableAlign[];
			numeric: boolean[];
	  };

const MAX_INLINE_DEPTH = 6;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const UNICODE_PUNCTUATION = /[\p{P}\p{S}]/u;
const BARE_ADDRESS = /(?:https?:\/\/|www\.)[^\s<]+/iy;
const TRAILING_PUNCTUATION = '?!.,:;*_~\'"';

const isBlank = (char: string | undefined): boolean => char === undefined || /\s/.test(char);
const isPunctuation = (char: string | undefined): boolean =>
	char !== undefined && UNICODE_PUNCTUATION.test(char);
const isAlphanumeric = (char: string | undefined): boolean =>
	char !== undefined && /[\p{L}\p{N}]/u.test(char);

/**
 * A link target that is safe to open: an http or https address with a host and no whitespace or
 * control characters. Anything else (javascript:, data:, relative paths, mailto:) is no link.
 */
export function safeHref(address: string): string | null {
	const trimmed = address.trim();
	if (!/^https?:\/\//i.test(trimmed) || /[^\u0021-\u007e\u0080-\uffff]/.test(trimmed)) return null;
	if (!URL.canParse(trimmed)) return null;
	const url = new URL(trimmed);
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	return url.hostname ? url.href : null;
}

export const readsAsNumber = (cell: string): boolean => {
	const text = cell.trim().replace(/^[+\-−~≈<>\s]+/, '');
	return /^[0-9]/.test(text);
};

const codeSpanEnd = (text: string, from: number): { length: number; end: number } => {
	let length = 0;
	while (text[from + length] === '`') length++;
	let k = from + length;
	while (k < text.length) {
		if (text[k] !== '`') {
			k++;
			continue;
		}
		let run = 0;
		while (text[k + run] === '`') run++;
		if (run === length) return { length, end: k };
		k += run;
	}
	return { length, end: -1 };
};

const closingBracket = (text: string, open: number): number => {
	let depth = 0;
	for (let k = open; k < text.length; k++) {
		const char = text[k];
		if (char === '\\') {
			k++;
		} else if (char === '`') {
			const span = codeSpanEnd(text, k);
			k = span.end === -1 ? k + span.length - 1 : span.end + span.length - 1;
		} else if (char === '[') {
			depth++;
		} else if (char === ']') {
			depth--;
			if (depth === 0) return k;
		}
	}
	return -1;
};

type Destination = { address: string; end: number };

const unescapeAddress = (address: string): string => address.replace(/\\([!-/:-@[-`{-~])/g, '$1');

const destinationAt = (text: string, from: number): Destination | null => {
	let k = from;
	while (text[k] === ' ' || text[k] === '\t') k++;
	let address: string;
	if (text[k] === '<') {
		const close = text.indexOf('>', k + 1);
		if (close === -1 || text.slice(k + 1, close).includes('\n')) return null;
		address = text.slice(k + 1, close);
		k = close + 1;
	} else {
		let depth = 0;
		const start = k;
		while (k < text.length && !/\s/.test(text[k])) {
			if (text[k] === '\\') {
				k += 2;
				continue;
			}
			if (text[k] === '(') depth++;
			if (text[k] === ')') {
				if (depth === 0) break;
				depth--;
			}
			k++;
		}
		address = text.slice(start, k);
	}
	while (text[k] === ' ' || text[k] === '\t' || text[k] === '\n') k++;
	const quote = text[k];
	if (quote === '"' || quote === "'" || quote === '(') {
		const closer = quote === '(' ? ')' : quote;
		const close = text.indexOf(closer, k + 1);
		if (close === -1) return null;
		k = close + 1;
		while (text[k] === ' ' || text[k] === '\t' || text[k] === '\n') k++;
	}
	return text[k] === ')' ? { address: unescapeAddress(address), end: k + 1 } : null;
};

const trimAddress = (match: string): string => {
	let address = match;
	for (;;) {
		const last = address[address.length - 1];
		if (last !== undefined && TRAILING_PUNCTUATION.includes(last)) {
			address = address.slice(0, -1);
			continue;
		}
		if (last === ')') {
			const opened = address.split('(').length - 1;
			const closed = address.split(')').length - 1;
			if (closed > opened) {
				address = address.slice(0, -1);
				continue;
			}
		}
		return address;
	}
};

const delimiterEnd = (text: string, from: number, char: string, length: number): number => {
	let k = from;
	while (k < text.length) {
		const current = text[k];
		if (current === '\\') {
			k += 2;
			continue;
		}
		if (current === '`') {
			const span = codeSpanEnd(text, k);
			k = span.end === -1 ? k + span.length : span.end + span.length;
			continue;
		}
		if (current !== char) {
			k++;
			continue;
		}
		let run = 0;
		while (text[k + run] === char) run++;
		const before = text[k - 1];
		const after = text[k + run];
		const rightFlanking =
			!isBlank(before) && (!isPunctuation(before) || isBlank(after) || isPunctuation(after));
		const closes = char === '_' ? rightFlanking && !isAlphanumeric(after) : rightFlanking;
		if (closes && run >= length && k > from) return k;
		k += run;
	}
	return -1;
};

type Context = { depth: number; inLink: boolean };

/**
 * Inline Markdown as a tree of text, code, strong, em, strikethrough, links and line breaks.
 * Written links and bare web addresses become links, and only when `safeHref` accepts the
 * address; everything the reader does not understand stays as plain text.
 */
export function parseInline(text: string): InlineNode[] {
	return inlineNodes(text, { depth: 0, inLink: false });
}

function inlineNodes(text: string, context: Context): InlineNode[] {
	const nodes: InlineNode[] = [];
	let buffer = '';
	const flush = () => {
		if (buffer) nodes.push({ type: 'text', text: buffer });
		buffer = '';
	};
	const nested = (source: string, inLink = context.inLink): InlineNode[] =>
		inlineNodes(source, { depth: context.depth + 1, inLink });
	const canNest = context.depth < MAX_INLINE_DEPTH;
	let i = 0;
	while (i < text.length) {
		const char = text[i];

		if (char === '\\') {
			const next = text[i + 1];
			if (next === '\n') {
				flush();
				nodes.push({ type: 'br' });
				i += 2;
			} else if (next !== undefined && ASCII_PUNCTUATION.test(next)) {
				buffer += next;
				i += 2;
			} else {
				buffer += char;
				i++;
			}
			continue;
		}

		if (char === '\n') {
			buffer = buffer.replace(/ +$/, '');
			flush();
			nodes.push({ type: 'br' });
			i++;
			while (text[i] === ' ' || text[i] === '\t') i++;
			continue;
		}

		if (char === '`') {
			const span = codeSpanEnd(text, i);
			if (span.end === -1) {
				buffer += '`'.repeat(span.length);
				i += span.length;
				continue;
			}
			let content = text.slice(i + span.length, span.end).replace(/\n/g, ' ');
			if (content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '') {
				content = content.slice(1, -1);
			}
			flush();
			nodes.push({ type: 'code', text: content });
			i = span.end + span.length;
			continue;
		}

		if (canNest && !context.inLink && (char === '[' || (char === '!' && text[i + 1] === '['))) {
			const isImage = char === '!';
			const open = isImage ? i + 1 : i;
			const close = closingBracket(text, open);
			if (close !== -1 && text[close + 1] === '(') {
				const destination = destinationAt(text, close + 2);
				if (destination) {
					const label = text.slice(open + 1, close);
					const href = safeHref(destination.address);
					flush();
					if (href) {
						const children = isImage
							? [{ type: 'text', text: label || destination.address } as InlineNode]
							: nested(label, true);
						nodes.push({ type: 'link', href, children });
					} else {
						nodes.push(
							...(isImage ? [{ type: 'text', text: label } as InlineNode] : nested(label))
						);
					}
					i = destination.end;
					continue;
				}
			}
		}

		if (char === '<' && !context.inLink) {
			const autolink = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(text.slice(i));
			const href = autolink ? safeHref(autolink[1]) : null;
			if (autolink && href) {
				flush();
				nodes.push({ type: 'link', href, children: [{ type: 'text', text: autolink[1] }] });
				i += autolink[0].length;
				continue;
			}
		}

		if (
			!context.inLink &&
			(char === 'h' || char === 'H' || char === 'w' || char === 'W') &&
			!isAlphanumeric(text[i - 1]) &&
			text[i - 1] !== '/' &&
			text[i - 1] !== '@'
		) {
			BARE_ADDRESS.lastIndex = i;
			const match = BARE_ADDRESS.exec(text);
			if (match) {
				const address = trimAddress(match[0]);
				const href = safeHref(/^www\./i.test(address) ? `https://${address}` : address);
				if (href && address.replace(/^(?:https?:\/\/|www\.)/i, '').length > 0) {
					flush();
					nodes.push({ type: 'link', href, children: [{ type: 'text', text: address }] });
					i += address.length;
					continue;
				}
			}
		}

		if (canNest && (char === '*' || char === '_' || char === '~')) {
			let run = 0;
			while (text[i + run] === char) run++;
			const before = text[i - 1];
			const after = text[i + run];
			const leftFlanking =
				!isBlank(after) && (!isPunctuation(after) || isBlank(before) || isPunctuation(before));
			const opens = char === '_' ? leftFlanking && !isAlphanumeric(before) : leftFlanking;
			if (opens && (char !== '~' || run === 2)) {
				let matched = false;
				for (
					let length = char === '~' ? 2 : Math.min(run, 3);
					length >= (char === '~' ? 2 : 1);
					length--
				) {
					const close = delimiterEnd(text, i + run, char, length);
					if (close === -1) continue;
					const inner = nested(text.slice(i + run, close));
					const prefix = char.repeat(run - length);
					buffer += prefix;
					flush();
					if (char === '~') nodes.push({ type: 'del', children: inner });
					else if (length === 3) {
						nodes.push({ type: 'strong', children: [{ type: 'em', children: inner }] });
					} else nodes.push({ type: length === 2 ? 'strong' : 'em', children: inner });
					i = close + length;
					matched = true;
					break;
				}
				if (matched) continue;
			}
			buffer += char.repeat(run);
			i += run;
			continue;
		}

		buffer += char;
		i++;
	}
	flush();
	return nodes;
}

type ItemDraft = { text: string; lists: ListDraft[] };
type ListDraft = { indent: number; ordered: boolean; start: number; items: ItemDraft[] };

const finishList = (draft: ListDraft): ListBlock => ({
	type: 'list',
	ordered: draft.ordered,
	start: draft.start,
	items: draft.items.map((item) => ({
		inline: parseInline(item.text),
		lists: item.lists.map(finishList)
	}))
});

type ListMarker = { indent: number; ordered: boolean; number: number; text: string };

const listMarker = (line: string): ListMarker | null => {
	let indent = 0;
	for (const char of line) {
		if (char === ' ') indent++;
		else if (char === '\t') indent += 4;
		else break;
	}
	const content = line.trim();
	const bullet = /^[-*+]\s+(.*)$/.exec(content);
	if (bullet) return { indent, ordered: false, number: 1, text: bullet[1].trim() };
	const numbered = /^(\d{1,9})[.)]\s+(.*)$/.exec(content);
	if (numbered) {
		return { indent, ordered: true, number: Number(numbered[1]), text: numbered[2].trim() };
	}
	return null;
};

const headingOf = (trimmed: string): { level: number; text: string } | null => {
	const match = /^(#{1,6})(?:\s+(.*?))?\s*$/.exec(trimmed);
	if (!match) return null;
	return {
		level: match[1].length,
		text: (match[2] ?? '').replace(/\s+#+$/, '').replace(/^#+$/, '')
	};
};

const isRule = (trimmed: string): boolean => {
	const marks = trimmed.replace(/ /g, '');
	return marks.length >= 3 && /^(?:-+|\*+|_+)$/.test(marks);
};

const isFence = (trimmed: string): boolean =>
	trimmed.startsWith('```') || trimmed.startsWith('~~~');

const isTableRow = (line: string): boolean => {
	const trimmed = line.trim();
	return trimmed.includes('|') && !isFence(trimmed);
};

const isTableSeparator = (line: string): boolean => {
	const trimmed = line.trim();
	return trimmed.includes('-') && trimmed.includes('|') && /^[|\-: ]+$/.test(trimmed);
};

const tableCells = (line: string): string[] => {
	let trimmed = line.trim();
	if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
	if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
	const cells: string[] = [];
	let cell = '';
	for (let k = 0; k < trimmed.length; k++) {
		if (trimmed[k] === '\\' && trimmed[k + 1] === '|') {
			cell += '|';
			k++;
		} else if (trimmed[k] === '|') {
			cells.push(cell.trim());
			cell = '';
		} else {
			cell += trimmed[k];
		}
	}
	cells.push(cell.trim());
	return cells;
};

const fitted = (cells: string[], count: number): string[] =>
	cells.length >= count
		? cells.slice(0, count)
		: [...cells, ...Array.from({ length: count - cells.length }, () => '')];

const alignOf = (cell: string): TableAlign => {
	const left = cell.startsWith(':');
	const right = cell.endsWith(':');
	if (left && right) return 'center';
	if (right) return 'right';
	return left ? 'left' : null;
};

/**
 * A small block-level Markdown reader for assistant answers: paragraphs, ATX headings, nested
 * bullet and numbered lists, fenced code, quotes, rules and pipe tables. Nothing in the result
 * is HTML: the page renders the tree with its own elements. An unclosed fence or a half-written
 * table still renders, as an answer streams in.
 */
export function parseMarkdown(markdown: string): MarkdownBlock[] {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const blocks: MarkdownBlock[] = [];
	let paragraph: string[] = [];
	let quote: string[] = [];
	let code: string[] | null = null;
	let fence = '';
	let lists: ListDraft[] = [];

	const flushParagraph = () => {
		if (paragraph.length > 0) {
			blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join('\n')) });
		}
		paragraph = [];
	};
	const flushQuote = () => {
		if (quote.length > 0) blocks.push({ type: 'quote', blocks: parseMarkdown(quote.join('\n')) });
		quote = [];
	};
	const closeList = () => {
		if (lists.length > 0) blocks.push(finishList(lists[0]));
		lists = [];
	};
	const flushAll = () => {
		flushParagraph();
		flushQuote();
		closeList();
	};
	const closeCode = () => {
		blocks.push({ type: 'code', text: (code ?? []).join('\n') });
		code = null;
	};

	const addItem = (marker: ListMarker) => {
		while (lists.length > 1 && marker.indent < lists[lists.length - 1].indent) lists.pop();
		let current = lists[lists.length - 1];
		if (current && marker.indent > current.indent) {
			const parent = current.items[current.items.length - 1];
			current = {
				indent: marker.indent,
				ordered: marker.ordered,
				start: marker.number,
				items: []
			};
			parent.lists.push(current);
			lists.push(current);
		} else if (current && current.ordered !== marker.ordered) {
			const replacement: ListDraft = {
				indent: marker.indent,
				ordered: marker.ordered,
				start: marker.number,
				items: []
			};
			if (lists.length === 1) {
				closeList();
			} else {
				lists.pop();
				const parent = lists[lists.length - 1].items[lists[lists.length - 1].items.length - 1];
				parent.lists.push(replacement);
			}
			lists.push(replacement);
			current = replacement;
		} else if (!current) {
			current = {
				indent: marker.indent,
				ordered: marker.ordered,
				start: marker.number,
				items: []
			};
			lists.push(current);
		}
		current.items.push({ text: marker.text, lists: [] });
	};

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		const trimmed = line.trim();

		if (code !== null) {
			if (trimmed.startsWith(fence)) closeCode();
			else code.push(line);
			continue;
		}
		if (isFence(trimmed)) {
			flushAll();
			fence = trimmed.slice(0, 3);
			code = [];
			continue;
		}
		if (trimmed === '') {
			flushParagraph();
			flushQuote();
			continue;
		}
		if (trimmed.startsWith('>')) {
			flushParagraph();
			closeList();
			quote.push(trimmed.slice(1).replace(/^ /, ''));
			continue;
		}
		flushQuote();

		const heading = headingOf(trimmed);
		if (heading) {
			flushParagraph();
			closeList();
			blocks.push({ type: 'heading', level: heading.level, inline: parseInline(heading.text) });
			continue;
		}
		if (isRule(trimmed)) {
			flushParagraph();
			closeList();
			blocks.push({ type: 'rule' });
			continue;
		}
		if (isTableRow(line) && isTableSeparator(lines[index + 1] ?? '')) {
			flushParagraph();
			closeList();
			const header = tableCells(line);
			const separator = tableCells(lines[index + 1]);
			const rows: string[][] = [];
			let next = index + 2;
			while (next < lines.length && lines[next].trim() !== '' && isTableRow(lines[next])) {
				rows.push(fitted(tableCells(lines[next]), header.length));
				next++;
			}
			blocks.push({
				type: 'table',
				header: header.map(parseInline),
				rows: rows.map((row) => row.map(parseInline)),
				align: fitted(separator, header.length).map(alignOf),
				numeric: header.map((_, column) => {
					const filled = rows.map((row) => row[column]).filter((cell) => cell !== '');
					return filled.length > 0 && filled.every(readsAsNumber);
				})
			});
			index = next - 1;
			continue;
		}
		const marker = listMarker(line);
		if (marker) {
			flushParagraph();
			addItem(marker);
			continue;
		}
		if (paragraph.length === 0 && lists.length > 0 && /^\s{2,}|^\t/.test(line)) {
			const items = lists[lists.length - 1].items;
			const last = items[items.length - 1];
			last.text = `${last.text} ${trimmed}`;
			continue;
		}
		closeList();
		paragraph.push(trimmed);
	}
	if (code !== null) closeCode();
	flushAll();
	return blocks;
}
