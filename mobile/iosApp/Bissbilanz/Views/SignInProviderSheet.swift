import AuthenticationServices
import CryptoKit
import SwiftUI

struct SignInProviderButtons: View {
    /// Shown until /api/auth/providers answers (or when it fails): the providers
    /// known to be configured in production. A failed fetch must never hide a
    /// working sign-in button.
    static let defaultEnabledProviders: Set<String> = ["infomaniak", "google"]

    let prompt: SignInPrompt

    @Environment(AuthManager.self) private var authManager
    @Environment(\.colorScheme) private var colorScheme
    @State private var authSession: ASWebAuthenticationSession?
    @State private var appleRawNonce = ""
    @State private var appleErrorMessage: String?
    @State private var fetchedProviders: Set<String>?
    @State private var providersFailed = false

    init(prompt: SignInPrompt = .choose) {
        self.prompt = prompt
    }

    private var isCustomServer: Bool {
        authManager.baseURL != BissbilanzAPI.defaultBaseURL
    }

    /// The official server's buttons until /api/auth/providers answers. A
    /// self-hosted server has no known set, so it shows none until it does.
    private var enabledProviders: Set<String> {
        fetchedProviders ?? (isCustomServer ? [] : SignInProviderButtons.defaultEnabledProviders)
    }

    var body: some View {
        let webProviders = prompt.webProviders(enabled: enabledProviders)
        VStack(spacing: 10) {
            ForEach(webProviders) { provider in
                providerButton(provider, isPrimary: provider == webProviders.first)
            }

            if prompt.showsApple(enabled: enabledProviders) {
                // A self-hosted server gets a token bound to its address; nil for
                // the official server (`AuthManager.appleNonce`).
                let nonceOrigin = authManager.appleNonceOrigin
                SignInWithAppleButton(.signIn) { request in
                    request.requestedScopes = [.fullName, .email]
                    // Apple embeds the hash of this in the identity token; the raw
                    // value travels separately so the server can compare the two.
                    appleErrorMessage = nil
                    let nonce = Self.randomNonce()
                    appleRawNonce = nonce
                    request.nonce = AuthManager.appleNonce(rawNonce: nonce, boundTo: nonceOrigin)
                } onCompletion: { result in
                    handleAppleCompletion(result)
                }
                // Apple's own button, as Apple requires, sized and cornered to sit
                // with the Ledger buttons: solid ink-black on light, white on dark.
                .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
                .id(colorScheme)
                .frame(height: Ledger.Metric.largeControlHeight)
                .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))

                if let appleErrorMessage {
                    Text(appleErrorMessage)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.destructive)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }

            if providersFailed, isCustomServer {
                LedgerFormNote(L10n.serverProvidersFailed, tint: Ledger.destructive)
                Button(L10n.serverProvidersRetry) {
                    Task { await loadProviders() }
                }
                .buttonStyle(.ledgerSecondaryWide)
                .controlSize(.large)
            }

            if authManager.signInFailure == .signupClosed {
                LedgerFormNote(L10n.signInSignupClosed, tint: Ledger.destructive)
            }
        }
        .task(id: authManager.baseURL) {
            fetchedProviders = nil
            await loadProviders()
        }
    }

    private func loadProviders() async {
        providersFailed = false
        guard prompt.loadsEnabledProviders else { return }
        if let providers = await authManager.fetchLoginProviders() {
            fetchedProviders = Set(providers)
        } else {
            providersFailed = true
        }
    }

    @ViewBuilder
    private func providerButton(_ provider: SignInProvider, isPrimary: Bool) -> some View {
        let button = Button(provider.label) {
            authSession = SignInFlow.start(authManager: authManager, provider: provider)
        }
        .controlSize(.large)

        if isPrimary {
            button.buttonStyle(.ledgerPrimaryWide)
        } else {
            button.buttonStyle(.ledgerSecondaryWide)
        }
    }

    private func handleAppleCompletion(_ result: Result<ASAuthorization, Error>) {
        if case let .failure(error) = result {
            appleRawNonce = ""
            if let appleError = error as? ASAuthorizationError {
                let failure = AppleSignInFailure.classify(appleError.code)
                guard failure != .cancelled else { return }
                appleErrorMessage = failure == .unavailable ? L10n.appleSignInUnavailable : L10n.appleSignInFailed
                // The description of these errors reaches Sentry as "[Filtered]",
                // so only the codes are sent.
                let code = (appleError as NSError).code
                guard AppleSignInFailure.shouldReport(appleError) else {
                    ErrorReporter.addBreadcrumb("Sign in with Apple unavailable", category: "auth", data: ["apple_error_code": code])
                    return
                }
                let underlying = AppleSignInFailure.underlyingError(of: appleError)
                var context: [String: Any] = [
                    "apple_error_code": code,
                    "has_underlying": underlying != nil,
                ]
                if let underlying {
                    context["underlying_code"] = underlying.code
                    context["underlying_domain"] = underlying.domain
                }
                ErrorReporter.captureWarning("Sign in with Apple failed", context: context)
            } else {
                appleErrorMessage = L10n.appleSignInFailed
                ErrorReporter.captureWarning("Sign in with Apple failed", context: ["reason": ErrorReporter.reason(for: error)])
            }
            return
        }
        guard case let .success(authorization) = result,
              let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let identityToken = String(data: tokenData, encoding: .utf8)
        else {
            appleRawNonce = ""
            appleErrorMessage = L10n.appleSignInFailed
            ErrorReporter.captureWarning("Sign in with Apple returned no identity token")
            return
        }

        // Apple only sends the name on the very first authorization.
        let name = [credential.fullName?.givenName, credential.fullName?.familyName]
            .compactMap { $0 }
            .joined(separator: " ")
        let nonce = appleRawNonce
        appleRawNonce = ""

        Task {
            let outcome = await authManager.signInWithApple(
                identityToken: identityToken,
                nonce: nonce,
                name: name.isEmpty ? nil : name
            )
            if case let .continuesOnWeb(url) = outcome {
                authSession = SignInFlow.start(authManager: authManager, url: url)
            }
        }
    }

    private static func randomNonce(length: Int = 32) -> String {
        var bytes = [UInt8](repeating: 0, count: length)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }
}

struct SignInProviderSheet: View {
    let prompt: SignInPrompt

    @Environment(AuthManager.self) private var authManager
    @Environment(\.dismiss) private var dismiss

    private var title: String {
        switch prompt {
        case .choose: L10n.signInChooseProvider
        case .apple: L10n.sessionExpiredTitle
        }
    }

    private var message: String {
        switch prompt {
        case .choose: L10n.signInChooseProviderHint
        case .apple: L10n.sessionExpiredMessage
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                LedgerScreenHeader(eyebrow: L10n.appName, title: title) {
                    Button(L10n.cancel) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                Text(message)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                SignInProviderButtons(prompt: prompt)
                if authManager.accessToken == nil {
                    ServerFooterRow()
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .presentationBackground(Ledger.ground)
        .presentationDetents([.medium, .large])
        .onChange(of: authManager.authState) { _, state in
            if state == .authenticated { dismiss() }
        }
    }
}
