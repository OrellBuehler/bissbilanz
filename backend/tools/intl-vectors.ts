// Records Bun's localeCompare and time zones for backend/internal/intl. Run from the
// repository root: backend/tools/bun.sh backend/tools/intl-vectors.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

let seed = 42;
const random = (n: number) => {
	seed = (seed * 1103515245 + 12345) & 0x7fffffff;
	return seed % n;
};
const pick = <T>(list: T[]) => list[random(list.length)];

const words =
	`Apfel apfel Äpfel äpfel Aepfel Zucchini zucchini Öl Oel Ol Über Uber über Straße Strasse strasse
Müesli Muesli Müsli Rüebli Birchermüesli Crème creme crème Café cafe caffè naïve œuf oeuf Œuf Ñandú nandu ñandú
Smørrebrød Łosoś losos Çay cay İstanbul istanbul ıspanak Brot Brötchen Brotchen brot-chen brot_chen brot.chen
brot,chen (Brot) "Brot" Brot! Brot? Brot& Brot/ Brot: Brot; Brot+ Brot* Brot% Brot° 7up 7-up 7.up 10 9 100
1/2 ½ 2 02 2a a2 a10 a1 A1 A-1 A_1 Coca-Cola Coca Cola CocaCola coca-cola 🍎 🍏 🍞Brot Brot🍞 寿司 すし スシ 김치
борщ Борщ ёлка елка σούπα Σούπα حمص חומוס – — … „Brot“ «Brot» ’ ' x' x’ × ÷ € $ £ # @ ~ ^ | \\ < > = [ ] { }`
		.split(/\s+/)
		.concat([
			'',
			' ',
			'a b',
			'a  b',
			'ab',
			'a\tb',
			'a\u00a0b',
			'a\u00adb',
			'a\u200bb',
			'a\u0308',
			'ä',
			'e\u0301',
			'é',
			'A\u0308B',
			'\ufeffa'
		])
		.concat([
			'Joghurt nature',
			'Joghurt Nature',
			'Joghurt, nature',
			'Joghurt-nature',
			'joghurt nature 3.5%',
			'Joghurt nature 3,5%'
		]);
const units = [...'abzABZäöüÄÖÜéèàçñß0129 -_.,()&/%+\'"’–½²µ°🍎'];
const text = () =>
	random(3) === 0
		? Array.from({ length: random(6) }, () => pick(units)).join('')
		: Array.from({ length: 1 + random(3) }, () => pick(words)).join(pick([' ', ', ', '-', '']));

const pairs: [string, string, number][] = [];
const add = (a: string, b: string) => pairs.push([a, b, a.localeCompare(b)]);
for (const a of words) for (const b of words) if (random(4) === 0) add(a, b);
for (let i = 0; i < 12_000; i++) add(text(), text());
for (let i = 0; i < 2_000; i++) {
	const a = text();
	const at = random(a.length + 1);
	add(a, a.slice(0, at) + pick(units) + a.slice(at));
}

const names = Intl.supportedValuesOf('timeZone').concat(
	'europe/ZURICH',
	'+05:30',
	'-0330',
	'+14',
	'EST',
	'EST5EDT',
	'US/Pacific-New',
	'GMT0'
);
const zones = names.map((timeZone) => {
	const format = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	});
	const at = Array.from({ length: 12 }, () =>
		Date.UTC(1970 + random(56), random(12), 1 + random(31), random(24), random(60))
	);
	return [timeZone, at.map((ms) => [ms, format.format(ms).replace(', ', ' ')])];
});

writeFileSync(
	join(import.meta.dir, '../internal/intl/testdata/vectors.json'),
	JSON.stringify({ pairs, zones })
);
console.log(`${pairs.length} pairs, ${zones.length} zones`);
