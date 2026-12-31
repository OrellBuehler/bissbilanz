/** A pattern of the command line: parts separated by `|`, each with `^` and `$` as in a regular expression. */
export type Pattern = { source: string; test: (text: string) => boolean };

export const parsePattern = (source: string): Pattern => {
	const parts = source.split('|').map((part) => {
		const start = part.startsWith('^');
		const end = part.endsWith('$');
		const text = part.slice(start ? 1 : 0, end ? -1 : undefined).toLowerCase();
		return { start, end, text };
	});
	return {
		source,
		test: (value) => {
			const lower = value.toLowerCase();
			return parts.some(({ start, end, text }) => {
				if (start && end) return lower === text;
				if (start) return lower.startsWith(text);
				if (end) return lower.endsWith(text);
				return lower.includes(text);
			});
		}
	};
};
