package signin

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"strings"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Profile is what a provider says about who signed in. A nil field was not sent.
type Profile struct {
	Sub string
	// EmailVerified: only verified addresses pass SIGNUP_ALLOWED_EMAILS.
	Email         *string
	EmailVerified *bool
	Name          *string
	AvatarURL     *string
}

// Provider is a configured sign-in provider.
type Provider struct {
	ID, Issuer, AuthorizeEndpoint, TokenEndpoint string
	// UserinfoEndpoint is "" when the ID token carries every claim.
	UserinfoEndpoint  string
	Scopes            string
	UsesPkce          bool
	FormPost          bool
	ClientID          string
	RedirectURI       string
	MobileRedirectURI string

	secret    func() (string, error)
	mapClaims func(claims, userinfo *js.Object) Profile
}

var providerIDs = []string{"infomaniak", "google", "apple"}

func claim(o *js.Object, name string) *string {
	if o == nil {
		return nil
	}
	if s, ok := o.Get(name).(string); ok && s != "" {
		return &s
	}
	return nil
}

func orClaim(a, b *string) *string {
	if a != nil {
		return a
	}
	return b
}

// Apple sends email_verified as the string "true"; the others as a boolean.
func verified(o *js.Object, name string) *bool {
	if o == nil {
		return nil
	}
	yes, no := true, false
	switch o.Get(name) {
	case true, "true":
		return &yes
	case false, "false":
		return &no
	}
	return nil
}

func subject(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func standardProfile(claims *js.Object) Profile {
	return Profile{Sub: subject(claim(claims, "sub")), Email: claim(claims, "email"), EmailVerified: verified(claims, "email_verified")}
}

var providerDefs = map[string]Provider{
	"infomaniak": {
		ID: "infomaniak", Issuer: "https://login.infomaniak.com",
		AuthorizeEndpoint: "https://login.infomaniak.com/authorize", TokenEndpoint: "https://login.infomaniak.com/token",
		UserinfoEndpoint: "https://login.infomaniak.com/oauth2/userinfo", Scopes: "openid email profile", UsesPkce: true,
		mapClaims: func(claims, userinfo *js.Object) Profile {
			// Infomaniak confirms the address when the account is created and does not
			// always send the claim, so only an explicit false counts as unverified.
			confirmed := verified(userinfo, "email_verified")
			if confirmed == nil {
				yes := true
				confirmed = &yes
			}
			return Profile{Sub: subject(orClaim(claim(userinfo, "sub"), claim(claims, "sub"))),
				Email: claim(userinfo, "email"), EmailVerified: confirmed,
				Name: claim(userinfo, "name"), AvatarURL: claim(userinfo, "picture")}
		},
	},
	"google": {
		ID: "google", Issuer: "https://accounts.google.com",
		AuthorizeEndpoint: "https://accounts.google.com/o/oauth2/v2/auth", TokenEndpoint: "https://oauth2.googleapis.com/token",
		Scopes: "openid email profile", UsesPkce: true,
		mapClaims: func(claims, _ *js.Object) Profile {
			p := standardProfile(claims)
			p.Name, p.AvatarURL = claim(claims, "name"), claim(claims, "picture")
			return p
		},
	},
	"apple": {
		ID: "apple", Issuer: "https://appleid.apple.com",
		AuthorizeEndpoint: "https://appleid.apple.com/auth/authorize", TokenEndpoint: "https://appleid.apple.com/auth/token",
		// Requesting name or email obliges Apple to reply with a form POST.
		Scopes: "name email", FormPost: true,
		mapClaims: func(claims, _ *js.Object) Profile { return standardProfile(claims) },
	},
}

func appleConfigured() bool {
	a := app.Config().Apple
	return a.ServicesID != "" && a.TeamID != "" && a.KeyID != "" && a.PrivateKey != ""
}

var appleKey = sync.OnceValues(func() (*ecdsa.PrivateKey, error) {
	// Env vars carry the .p8 with escaped newlines.
	text := strings.ReplaceAll(app.Config().Apple.PrivateKey, `\n`, "\n")
	invalid := errors.New(`"pkcs8" must be PKCS#8 formatted string`)
	if !strings.HasPrefix(text, "-----BEGIN PRIVATE KEY-----") {
		return nil, invalid
	}
	block, _ := pem.Decode([]byte(text))
	if block == nil {
		return nil, invalid
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil, invalid
	}
	return key, nil
})

// appleClientSecret: Apple has no static secret, it is a JWT signed with the .p8 key.
func appleClientSecret() (string, error) {
	cfg := app.Config().Apple
	key, err := appleKey()
	if err != nil {
		return "", err
	}
	now := clock.Now().Unix()
	encode := base64.RawURLEncoding.EncodeToString
	input := encode(js.AppendJSON(nil, js.NewObject("alg", "ES256", "kid", cfg.KeyID))) + "." +
		encode(js.AppendJSON(nil, js.NewObject("iss", cfg.TeamID, "sub", cfg.ServicesID,
			"aud", "https://appleid.apple.com", "iat", now, "exp", now+5*60)))
	sum := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, key, sum[:])
	if err != nil {
		return "", err
	}
	signature := make([]byte, 2*crypto.SHA256.Size())
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return input + "." + encode(signature), nil
}

// ProviderByID is nil for a provider that is unknown or has no credentials.
func ProviderByID(id string) *Provider {
	p, ok := providerDefs[id]
	if !ok {
		return nil
	}
	cfg := app.Config()
	if id == "apple" {
		if !appleConfigured() {
			return nil
		}
		p.ClientID, p.secret = cfg.Apple.ServicesID, appleClientSecret
	} else {
		clientID, secret := cfg.Google.ClientID, cfg.Google.ClientSecret
		if id == "infomaniak" {
			clientID, secret = cfg.Infomaniak.ClientID, cfg.Infomaniak.ClientSecret
		}
		clientID, secret = js.Trim(clientID), js.Trim(secret)
		if clientID == "" || secret == "" {
			return nil
		}
		p.ClientID, p.secret = clientID, func() (string, error) { return secret, nil }
	}
	if id == "infomaniak" {
		// Its redirect URI predates the per-provider callback paths and is
		// registered in their console.
		p.RedirectURI, p.MobileRedirectURI = cfg.Infomaniak.RedirectURI, cfg.App.URL+"/api/auth/mobile/callback"
	} else {
		p.RedirectURI, p.MobileRedirectURI = cfg.App.URL+"/api/auth/callback/"+id, cfg.App.URL+"/api/auth/mobile/callback/"+id
	}
	return &p
}

func EnabledProviderIDs() []string {
	ids := []string{}
	for _, id := range providerIDs {
		if ProviderByID(id) != nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// DefaultProviderID is what a login without ?provider= uses.
func DefaultProviderID() string {
	if ids := EnabledProviderIDs(); len(ids) > 0 {
		return ids[0]
	}
	return "infomaniak"
}

// NativeProviderIDs is what the iOS app signs in with itself.
func NativeProviderIDs() []string {
	if js.Trim(app.Config().Apple.BundleID) != "" {
		return []string{"apple"}
	}
	return []string{}
}
