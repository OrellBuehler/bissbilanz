import AuthenticationServices
import SwiftUI

/// The ways to sign in through the web flow. Apple is handled natively instead.
enum SignInProvider: String, CaseIterable, Identifiable {
    case infomaniak
    case google
    /// The server's own page, for a username and password or a passkey.
    case local
    /// The same page on a server without passwords.
    case passkey

    var id: String { rawValue }

    var label: String {
        switch self {
        case .infomaniak:
            L10n.signInWithInfomaniak
        case .google:
            L10n.signInWithGoogle
        case .local:
            L10n.signInWithPasswordOrPasskey
        case .passkey:
            L10n.signInWithPasskey
        }
    }

    var systemImage: String {
        switch self {
        case .infomaniak: "person.crop.circle"
        case .google: "globe"
        case .local: "key"
        case .passkey: "person.badge.key"
        }
    }
}

/// Builds, configures and starts the OIDC web sign-in session. Shared between
/// the login screen and the Settings "Sign in to sync" flow — the caller must
/// retain the returned session until the callback fires.
@MainActor
enum SignInFlow {
    static func start(
        authManager: AuthManager,
        provider: SignInProvider = .infomaniak
    ) -> ASWebAuthenticationSession? {
        guard let url = authManager.buildLoginURL(provider: provider.rawValue) else { return nil }
        return start(authManager: authManager, url: url)
    }

    static func start(authManager: AuthManager, url: URL) -> ASWebAuthenticationSession {
        let session = ASWebAuthenticationSession(
            url: url,
            callbackURLScheme: "bissbilanz"
        ) { callbackURL, error in
            guard let callbackURL, error == nil else { return }
            Task {
                await authManager.handleCallback(url: callbackURL)
            }
        }
        session.prefersEphemeralWebBrowserSession = false
        session.presentationContextProvider = ASWebAuthenticationPresentationContextProvider.shared
        session.start()
        return session
    }
}

/// How the login screen treats a failed native Sign in with Apple request.
enum AppleSignInFailure: Equatable {
    /// The user dismissed the sheet: nothing to show or report.
    case cancelled
    /// `.unknown` (1000) or `.notInteractive`: what a device without a signed-in
    /// Apple Account reports. The user is pointed at the other sign-in options.
    case unavailable
    case failed

    static func classify(_ code: ASAuthorizationError.Code) -> AppleSignInFailure {
        switch code {
        case .canceled: .cancelled
        case .unknown, .notInteractive: .unavailable
        default: .failed
        }
    }

    static func underlyingError(of error: ASAuthorizationError) -> NSError? {
        (error as NSError).userInfo[NSUnderlyingErrorKey] as? NSError
    }

    /// A bare `.unknown` with no underlying error is the expected result on a
    /// device without an Apple Account (App Review's devices hit it on every
    /// submission, BISSBILANZ-3M), so it only leaves a breadcrumb.
    static func shouldReport(_ error: ASAuthorizationError) -> Bool {
        switch classify(error.code) {
        case .cancelled: false
        case .unavailable: error.code != .unknown || underlyingError(of: error) != nil
        case .failed: true
        }
    }
}

/// The first screen: the mark and name, the sign-in providers, and the way
/// into the app without an account.
struct LoginView: View {
    @Environment(AppModeManager.self) private var appModeManager

    var body: some View {
        LedgerFullScreenState(title: L10n.appName, message: L10n.trackNutrition) {
            LedgerAppMark()
        } actions: {
            SignInProviderButtons()
            VStack(alignment: .leading, spacing: 2) {
                Button(L10n.continueWithoutAccount) {
                    appModeManager.setMode(.local)
                }
                .buttonStyle(.ledgerTertiary)
                .padding(.leading, -4)
                Text(L10n.localModeExplainer)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 8)
            ServerFooterRow()
        }
    }
}

final class ASWebAuthenticationPresentationContextProvider: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = ASWebAuthenticationPresentationContextProvider()

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        ASPresentationAnchor()
    }
}
