import { lookup as realLookup } from 'node:dns/promises';

/** Every name resolves to a public address, except the ones made to test the refusal. */
export const lookup = (host: string, options: never) => {
	if (!process.env.PARITY_UPSTREAM) return realLookup(host, options);
	if (host.startsWith('private.')) return Promise.resolve([{ address: '10.0.0.7', family: 4 }]);
	if (host.startsWith('nxdomain.'))
		return Promise.reject(new Error(`getaddrinfo ENOTFOUND ${host}`));
	return Promise.resolve([{ address: '93.184.216.34', family: 4 }]);
};
