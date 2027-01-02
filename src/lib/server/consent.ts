import type { User } from './db';
import {
	createAuthorization,
	createAuthorizationCode,
	isLoopbackRedirectUri,
	isValidCodeChallengeS256,
	validateRedirectUri
} from './oauth';
import { isClientIdMetadataUrl, resolveOAuthClient } from './oauth-cimd';
import { getIssuer } from './oauth-metadata';
import type { ConsentAnswer, ConsentQuery } from './validation/auth';

/** Why an authorization request cannot be shown: a `code` of `/oauth/error`. */
export class ConsentError extends Error {
	constructor(
		readonly code: string,
		readonly detail?: string
	) {
		super(code);
		this.name = 'ConsentError';
	}
}

async function checkedClient(query: ConsentQuery) {
	const client = await resolveOAuthClient(query.client_id);
	if (!client) throw new ConsentError('invalid_client', query.client_id);
	if (!validateRedirectUri(client, query.redirect_uri)) {
		throw new ConsentError('unregistered_redirect_uri', query.redirect_uri);
	}
	if (query.code_challenge_method !== 'S256') {
		throw new ConsentError('invalid_code_challenge_method', query.code_challenge_method);
	}
	if (!isValidCodeChallengeS256(query.code_challenge)) {
		throw new ConsentError('invalid_code_challenge');
	}
	return client;
}

/** Who asks for access and where the answer goes, for the consent page. */
export async function describeConsent(query: ConsentQuery) {
	const client = await checkedClient(query);
	return {
		clientName: client.clientName,
		clientHost: isClientIdMetadataUrl(query.client_id) ? new URL(query.client_id).hostname : null,
		redirectHost: new URL(query.redirect_uri).host,
		loopbackRedirect: isLoopbackRedirectUri(query.redirect_uri)
	};
}

/** Records the answer and returns the address of the client that receives it. */
export async function answerConsent(user: User, answer: ConsentAnswer, url: URL) {
	await checkedClient(answer);
	const callback = new URL(answer.redirect_uri);
	if (answer.approve) {
		await createAuthorization(user.id, answer.client_id);
		callback.searchParams.set(
			'code',
			await createAuthorizationCode(
				user.id,
				answer.client_id,
				answer.redirect_uri,
				answer.code_challenge
			)
		);
	} else {
		callback.searchParams.set('error', 'access_denied');
		callback.searchParams.set('error_description', 'User denied authorization');
	}
	callback.searchParams.set('state', answer.state);
	callback.searchParams.set('iss', getIssuer(url));
	return callback.toString();
}
