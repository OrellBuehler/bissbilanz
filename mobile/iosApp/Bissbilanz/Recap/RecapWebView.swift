import SwiftUI
import WebKit

/// The page that draws a review: the web's `/embed/recap`, which needs no
/// sign-in and never sees a token. The app hands it the data.
enum RecapPage {
    static func url(server: String, locale: AppLocale) -> URL? {
        let base = server.hasSuffix("/") ? String(server.dropLast()) : server
        return URL(string: base + (locale == .de ? "/de" : "") + "/embed/recap")
    }
}

enum RecapPageError: Error {
    case status(Int)
    case redirected
    case stopped
    case page(String)
}

struct RecapWebView: UIViewRepresentable {
    static let handlerName = "recapHost"

    let url: URL
    let payload: String
    let onMessage: (RecapHostMessage) -> Void
    let onFailed: (Error) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(view: self)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(context.coordinator, name: Self.handlerName)
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.allowsLinkPreview = false
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.bounces = false
        // The page keeps clear of the notch itself (`env(safe-area-inset-*)`).
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_: WKWebView, context: Context) {
        context.coordinator.view = self
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator _: Coordinator) {
        webView.stopLoading()
        // The controller holds its handler, and with it the coordinator.
        webView.configuration.userContentController.removeScriptMessageHandler(forName: handlerName)
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var view: RecapWebView
        private var hasFailed = false

        init(view: RecapWebView) {
            self.view = view
        }

        func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame,
                  let text = message.body as? String,
                  let parsed = RecapHostMessage.parse(text)
            else { return }
            if parsed == .ready {
                message.webView?.callAsyncJavaScript(
                    "window.recapHost.load(payload)",
                    arguments: ["payload": view.payload],
                    in: nil,
                    in: .page
                )
            }
            view.onMessage(parsed)
        }

        // The async forms: a completion handler with other annotations than
        // the SDK's compiles and is never called.
        func webView(
            _: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction
        ) async -> WKNavigationActionPolicy {
            if navigationAction.request.url == view.url { return .allow }
            fail(RecapPageError.redirected)
            return .cancel
        }

        func webView(
            _: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse
        ) async -> WKNavigationResponsePolicy {
            let status = (navigationResponse.response as? HTTPURLResponse)?.statusCode ?? 200
            guard status >= 400 else { return .allow }
            fail(RecapPageError.status(status))
            return .cancel
        }

        func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError error: Error) {
            fail(error)
        }

        func webView(_: WKWebView, didFail _: WKNavigation!, withError error: Error) {
            fail(error)
        }

        func webViewWebContentProcessDidTerminate(_: WKWebView) {
            fail(RecapPageError.stopped)
        }

        /// Refusing a navigation fails it a second time; the first reason counts.
        private func fail(_ error: Error) {
            guard !hasFailed else { return }
            hasFailed = true
            view.onFailed(error)
        }
    }
}
