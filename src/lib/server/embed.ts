export const embedPolicy = (policy: string): string =>
	policy
		.split(';')
		.map((directive) => directive.trim())
		.map((directive) => {
			const [name, ...sources] = directive.split(/\s+/);
			if (name === 'connect-src') return "connect-src 'self'";
			if (name === 'img-src') return "img-src 'self' data:";
			if (name === 'script-src' || name === 'frame-src') {
				const own = sources.filter((source) => !source.startsWith('https:'));
				return [name, ...(own.length ? own : ["'none'"])].join(' ');
			}
			return directive;
		})
		.filter(Boolean)
		.join('; ');

export const withoutAnalytics = (html: string): string =>
	html.replace(/<script\b[^>]*\bdata-website-id=[^>]*><\/script>/, '');
