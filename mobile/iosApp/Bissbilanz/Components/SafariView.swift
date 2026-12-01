import SafariServices
import SwiftUI

/// Minimal in-app browser for the public help center, shared by every tip's
/// "Learn more" action and the Settings help row. Its bars carry the Ledger
/// ground and ink controls.
struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context _: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.preferredBarTintColor = Ledger.UI.ground
        controller.preferredControlTintColor = Ledger.UI.ink
        controller.dismissButtonStyle = .close
        return controller
    }

    func updateUIViewController(_: SFSafariViewController, context _: Context) {}
}
