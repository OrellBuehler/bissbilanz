import { usernameKey } from '../../../src/lib/auth-rules';
import { isClientIdMetadataUrl, parseClientIdMetadata } from '../../../src/lib/server/oauth-cimd';
import { randomizer, record, write } from './lib';

const r = randomizer(11);
const names = [
	'',
	'ab',
	'abc',
	'  Anna.Meier  ',
	'anna@example.com',
	'a b c',
	'-abc',
	'abc-',
	'a..b',
	'x'.repeat(64),
	'x'.repeat(65),
	'ＡＢＣ',
	'İstanbul',
	'ﬁsh',
	'﻿abc ',
	...Array.from({ length: 400 }, () =>
		r.list(8, () => r.pick([...'abAB19._-+@ !/', 'ä', 'İ', 'K', 'ﬀ', '\t', ' '])).join('')
	)
];

const hosts = [
	'app.example',
	'APP.example',
	'localhost',
	'a.localhost',
	'printer.local',
	'127.0.0.1',
	'127.1',
	'0x7f.0.0.1',
	'[::1]',
	'single',
	'user@app.example',
	'app.example:443',
	'app.example:8443',
	'app.example.',
	'xn--bcher-kva.example',
	'bücher.example'
];
const paths = ['', '/', '/c', '/a/../c', '/./c', '/%2e/c', '/a b', '/c?q=1', '/c#f', '/c#', '//'];
const urls = [
	'http://app.example/c',
	'HTTPS://app.example/c',
	'https:/app.example/c',
	'https://',
	'urn:x',
	'client-id'
];
for (const host of hosts) for (const path of paths) urls.push(`https://${host}${path}`);

const ID = 'https://app.example/client';
const doc = (change: Record<string, unknown>) => ({
	client_id: ID,
	redirect_uris: ['https://app.example/cb/'],
	...change
});
const documents: unknown[] = [
	null,
	1,
	'x',
	[],
	{},
	doc({}),
	doc({ client_id: 'other' }),
	doc({ redirect_uris: [] }),
	doc({ redirect_uris: 'https://app.example/cb' }),
	doc({ redirect_uris: [1] }),
	doc({ redirect_uris: Array(10).fill('https://app.example/cb') }),
	doc({ redirect_uris: Array(11).fill('https://app.example/cb') }),
	doc({ redirect_uris: Array(51).fill('https://app.example/cb') }),
	doc({ redirect_uris: ['http://app.example/cb'] }),
	doc({ redirect_uris: ['http://localhost:3/cb', 'http://127.0.0.1/', 'com.app:/cb'] }),
	doc({ redirect_uris: ['javascript:alert(1)'] }),
	doc({ token_endpoint_auth_method: 'none' }),
	doc({ token_endpoint_auth_method: 'client_secret_post' }),
	doc({ token_endpoint_auth_method: null }),
	doc({ token_endpoint_auth_methods_supported: ['none'] }),
	doc({ token_endpoint_auth_methods_supported: ['private_key_jwt'] }),
	doc({ token_endpoint_auth_methods_supported: [] }),
	doc({ token_endpoint_auth_methods_supported: null }),
	doc({ token_endpoint_auth_methods_supported: 'none' }),
	doc({
		token_endpoint_auth_method: 'private_key_jwt',
		token_endpoint_auth_methods_supported: ['none', 'private_key_jwt']
	}),
	doc({
		token_endpoint_auth_method: 'none',
		token_endpoint_auth_methods_supported: ['private_key_jwt']
	}),
	doc({ token_endpoint_auth_method: null, token_endpoint_auth_methods_supported: ['none'] }),
	doc({ grant_types: ['refresh_token', 'authorization_code'] }),
	doc({ grant_types: [] }),
	doc({ grant_types: null }),
	doc({ response_types: ['code'] }),
	doc({ response_types: 'code' }),
	doc({ client_name: 'n'.repeat(300), client_uri: 'u'.repeat(3000) }),
	doc({ client_name: '😀'.repeat(200), client_uri: '' }),
	doc({ client_name: 5, client_uri: {} })
];

write('auth', {
	username: record(
		usernameKey,
		names.map((n) => [n] as [string])
	),
	clientURL: record(
		isClientIdMetadataUrl,
		urls.map((u) => [u] as [string])
	),
	metadata: record(
		(body: unknown) => parseClientIdMetadata(ID, body),
		documents.map((d) => [d] as [unknown])
	)
});
