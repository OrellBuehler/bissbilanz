import { createHash, randomBytes } from 'node:crypto';

export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** The same id in another scenario's copy of the world: prefix and number stay readable. */
export const deriveId = (salt: string, id: string) => {
	const h = sha256(`${salt}`);
	const [head, , , , tail] = id.split('-');
	return `${head}-${h.slice(0, 4)}-4${h.slice(4, 7)}-8${h.slice(7, 10)}-${tail}`;
};

export const newSalt = () => randomBytes(8).toString('hex');
