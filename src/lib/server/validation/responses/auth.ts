import 'zod-openapi';
import { z } from 'zod';

// Deliberately an array of strings, not an enum: new providers must be
// addable without breaking iOS Codable decoding on older builds.
export const authProvidersResponseSchema = z
	.object({
		providers: z.array(z.string()),
		// Providers the iOS app signs in with natively (Sign in with Apple), even when
		// the web flow in `providers` is not configured. Absent on older servers.
		nativeProviders: z.array(z.string()).optional(),
		// Sign-in on the server's own page, which an app opens with `provider=local`: with
		// a username and password, and with a passkey. Absent on older servers.
		localAccounts: z.boolean().optional(),
		passkeys: z.boolean().optional()
	})
	.meta({ id: 'AuthProvidersResponse' });

// Shared by both mobile sign-in exchanges (code/refresh_token and native
// Sign in with Apple): both mint the same OAuth-style token pair.
export const mobileTokenResponseSchema = z
	.object({
		access_token: z.string(),
		refresh_token: z.string(),
		token_type: z.literal('Bearer'),
		expires_in: z.number()
	})
	.meta({ id: 'MobileTokenResponse' });

export const signupClosedResponseSchema = z
	.object({
		error: z.string(),
		code: z.literal('signup_closed')
	})
	.meta({ id: 'SignupClosedResponse' });

// The first factor was right, but the account asks for a second one. The app opens
// `continue_path` on the server in a browser; that flow ends in the usual deep link with
// a one-time code. Absent when the request carried no state and code_challenge.
export const twoFactorRequiredResponseSchema = z
	.object({
		error: z.string(),
		code: z.literal('two_factor_required'),
		continue_path: z.string().optional()
	})
	.meta({ id: 'TwoFactorRequiredResponse' });
