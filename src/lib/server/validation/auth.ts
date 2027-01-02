import 'zod-openapi';
import { z } from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { PASSKEY_NAME_MAX_LENGTH } from '$lib/auth-rules';

// One or the other: an authorization code from the mobile OIDC redirect flow,
// or a refresh token to mint a new access token without re-authenticating.
export const mobileTokenRequestSchema = z
	.union([
		z.object({
			code: z.string().min(1).max(2048),
			// PKCE verifier for the S256 challenge sent when the login flow started.
			// Required whenever a challenge was sent; optional for builds that predate PKCE.
			code_verifier: z.string().min(1).max(256).optional()
		}),
		z.object({ refresh_token: z.string().min(1).max(2048) })
	])
	.meta({ id: 'MobileTokenRequest' });

export const appleSignInRequestSchema = z
	.object({
		identity_token: z.string().min(1).max(8192),
		nonce: z.string().min(1).max(256),
		name: z.string().max(256).optional(),
		// The address the app signed in at (scheme, host, port). With it the token must
		// carry the nonce bound to that address, and the address must be this server's.
		server_origin: z.string().min(1).max(512).optional(),
		// Where a sign-in goes on when the account asks for a second factor: the state and
		// the PKCE challenge (S256) of the browser flow the app then opens. Without them
		// such a sign-in is refused with no way on.
		state: z.string().min(1).max(128).optional(),
		code_challenge: z
			.string()
			.regex(/^[A-Za-z0-9\-_]{43}$/)
			.optional()
	})
	.meta({ id: 'AppleSignInRequest' });

/** The id of the sign-in an app opened on this page; without it the browser signs in. */
const appSignInId = z.string().min(1).max(128).optional();
/** The `redirect` of the page's address; `returnAddress` says which ones count. */
const redirect = z.string().optional();
const password = z.string().min(1).max(1024);
const code = z.string().trim().min(6).max(40);

// The browser's WebAuthn answer. Only its frame is checked here; @simplewebauthn/server
// verifies every part of it.
const base64Url = z.string().min(1).max(100_000);
const credential = z.object({
	id: z.string().min(1).max(2048),
	rawId: z.string().min(1).max(2048),
	type: z.literal('public-key'),
	clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
	authenticatorAttachment: z.string().max(64).optional()
});
const passkeyRegistration = credential.extend({
	response: z.object({
		clientDataJSON: base64Url,
		attestationObject: base64Url,
		transports: z.array(z.string().max(32)).max(16).optional()
	})
});
const passkeyAssertion = credential.extend({
	response: z.object({
		clientDataJSON: base64Url,
		authenticatorData: base64Url,
		signature: base64Url,
		userHandle: z.string().max(1024).optional()
	})
});

const assertion = passkeyAssertion as unknown as z.ZodType<AuthenticationResponseJSON>;
const registration = passkeyRegistration as unknown as z.ZodType<RegistrationResponseJSON>;

export const localSignInSchema = z.object({
	username: z.string().min(1).max(256),
	password,
	app: appSignInId,
	redirect
});
export const passkeySignInSchema = z.object({ passkey: assertion, app: appSignInId, redirect });
export const secondFactorSchema = z.object({ code });
export const confirmationSchema = z.union([
	z.object({ password }),
	z.object({ code }),
	z.object({ passkey: assertion })
]);
export const setPasswordSchema = z.object({
	username: z.string().min(1).max(256).optional(),
	password
});
export const passkeyNameSchema = z.object({
	name: z.string().trim().min(1).max(PASSKEY_NAME_MAX_LENGTH)
});
export const addPasskeySchema = z.object({ passkey: registration });

/** The parameters of an authorization request, as the client put them on the consent page. */
export const consentQuerySchema = z.object({
	client_id: z.string().min(1),
	redirect_uri: z.string().min(1),
	state: z.string().min(1),
	code_challenge: z.string().min(1),
	code_challenge_method: z.string().min(1)
});
export const consentAnswerSchema = consentQuerySchema.extend({ approve: z.boolean() });
export type ConsentQuery = z.infer<typeof consentQuerySchema>;
export type ConsentAnswer = z.infer<typeof consentAnswerSchema>;

export const redirectUriSchema = z.object({ redirectUri: z.string().trim().min(1) });
