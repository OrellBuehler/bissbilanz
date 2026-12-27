// Preloaded by the recorders: the translated texts otherwise exist only inside Vite.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '../../..');
const settings = JSON.parse(readFileSync(join(root, 'project.inlang/settings.json'), 'utf8'));
const paths: string[] = settings['plugin.inlang.messageFormat'].pathPattern;
const texts = Object.fromEntries(
	settings.locales.map((locale: string) => [
		locale,
		Object.assign(
			{},
			...paths.map((path) =>
				JSON.parse(readFileSync(join(root, path.replace('{locale}', locale)), 'utf8'))
			)
		)
	])
);

Bun.plugin({
	name: 'messages',
	setup(build) {
		build.onLoad({ filter: /src\/lib\/paraglide\/messages\.js$/ }, () => {
			const keys = Object.keys(texts.en).filter(
				(key) => /^[a-z]\w*$/i.test(key) && typeof texts.en[key] === 'string'
			);
			const lines = keys.map((key) => `export const ${key} = text(${JSON.stringify(key)});`);
			return {
				loader: 'js',
				contents: `import { getLocale } from './runtime.js';
const texts = ${JSON.stringify(texts)};
const text = (key) => (inputs = {}, options = {}) =>
	texts[options.locale ?? getLocale()][key].replace(/\\{(\\w+)\\}/g, (_, name) => String(inputs[name]));
${lines.join('\n')}`
			};
		});
	}
});
