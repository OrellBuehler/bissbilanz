import { readFileSync, writeFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-bun';
import type { Adapter, Builder } from '@sveltejs/kit';

/**
 * adapter-bun for the TypeScript server, and beside it `build/pages` for the Go server: the
 * public pages as finished HTML, `app.html`, the empty page every other address gets, and
 * `routes.json`, the addresses there are. The TypeScript server renders the public pages
 * itself, so it is not told about the finished ones.
 */
export const withStaticPages = (options: Parameters<typeof adapter>[0]): Adapter => {
	const bun = adapter(options);
	return {
		...bun,
		async adapt(builder) {
			const unaware: Partial<Builder> = {
				writePrerendered: () => [],
				prerendered: { pages: new Map(), assets: new Map(), redirects: new Map(), paths: [] },
				generateServerInstance(file, options) {
					builder.generateServerInstance(file, options);
					const code = readFileSync(file, 'utf8');
					const changed = code.replace(/(prerendered_routes: new Set\()\[[^\]]*\]/, '$1[]');
					if (changed === code) throw new Error('The server does not list its finished pages');
					writeFileSync(file, changed);
				}
			};
			await bun.adapt(
				new Proxy(builder, {
					get: (target, name) => Reflect.get(name in unaware ? unaware : target, name)
				})
			);

			builder.writePrerendered('build/pages');
			await builder.generateFallback('build/pages/app.html');
			const routes = builder.routes
				.filter(({ page }) => page.methods.length > 0)
				.map(({ id }) => id.replace(/\/\([^)]+\)/g, '') || '/')
				.sort();
			const unknown = routes.find((id) => /\[\[|\[\.\.\.|=/.test(id));
			if (unknown) throw new Error(`The Go server cannot match ${unknown}`);
			writeFileSync('build/pages/routes.json', JSON.stringify(routes, null, '\t'));
		}
	};
};
