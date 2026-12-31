// Run from the repository root:
//   backend/tools/bun.sh backend/tools/vectors/outbound.ts
import { isPublicIp } from '../../../src/lib/server/public-ip';
import { randomizer, record, write } from './lib';

const r = randomizer();
const byte = () => r.pick([0, 1, 10, 100, 127, 169, 172, 192, 198, 223, 224, 254, 255, r.int(256)]);
const v4 = () =>
	r.pick([
		`${byte()}.${byte()}.${byte()}.${byte()}`,
		`100.${60 + r.int(70)}.0.1`,
		`172.${14 + r.int(20)}.0.1`,
		`192.0.${r.int(3)}.1`,
		`198.${16 + r.int(5)}.0.1`
	]);
const group = () => r.int(65536).toString(16);
const v6 = () =>
	r.pick([
		'::',
		'::1',
		'::2',
		`::ffff:${v4()}`,
		`::ffff:0:${group()}:${group()}`,
		`64:ff9b::${group()}:${group()}`,
		`64:ff9b:1::${group()}`,
		`64:ff9c::1`,
		`${r.pick(['fc', 'fd', 'fe'])}${r.int(256).toString(16).padStart(2, '0')}::${group()}`,
		`2001:${group()}::${group()}`,
		`2a00:1450:400a:${group()}::200e`
	]);

write('outbound', {
	public: record(
		isPublicIp,
		Array.from({ length: 1500 }, () => [r.chance(0.5) ? v4() : v6()] as [string])
	)
});
