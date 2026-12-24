import SwiftUI

/// The review's fixed colours outside the page (`--recap-*` in the web's
/// `app.css`): it is a poster, the same in light and dark.
enum RecapPalette {
    static let ink = Color(hex: 0x0E1116)
    static let paper = Color(hex: 0xFFFFFF)
    static let blue = Color(hex: 0x1D4ED8)
    static let sky = Color(hex: 0x7CA8FF)
}

/// A yearly review, full screen: the web's story in a web view.
struct RecapView: View {
    let year: Int

    @Environment(RecapStore.self) private var recaps
    @Environment(BissbilanzAPI.self) private var api
    @Environment(\.dismiss) private var dismiss

    @State private var load: RecapLoad?
    @State private var isPageReady = false
    @State private var card: ExportedArchive?

    var body: some View {
        ZStack {
            RecapPalette.ink.ignoresSafeArea()
            content
        }
        .statusBarHidden()
        .task { await open() }
        .sheet(item: $card) { card in
            ShareSheet(url: card.url)
                .ledgerSheet()
        }
    }

    @ViewBuilder
    private var content: some View {
        switch load {
        case let .ready(payload, preview)?:
            if let url = RecapPage.url(server: api.baseURL, locale: L10n.currentLocale) {
                RecapWebView(
                    url: url,
                    payload: payload,
                    onMessage: { handle($0, preview: preview) },
                    onFailed: fail
                )
                .ignoresSafeArea()
            }
            if !isPageReady {
                RecapNotice(onClose: close)
            }
        case .missing?:
            RecapNotice(
                title: L10n.recapMissingTitle,
                message: L10n.recapMissingBody(days: RecapCalendar.minLoggedDays),
                onClose: close
            )
        case .failed?:
            RecapNotice(
                title: L10n.recapFailedTitle,
                message: L10n.recapFailedBody,
                onRetry: { Task { await open() } },
                onClose: close
            )
        case nil:
            RecapNotice(onClose: close)
        }
    }

    private func open() async {
        isPageReady = false
        load = nil
        load = await recaps.load(year)
    }

    private func close() {
        dismiss()
    }

    private func fail(_ error: Error) {
        ErrorReporter.capture(error, context: ["operation": "RecapView.page"])
        load = .failed
    }

    private func handle(_ message: RecapHostMessage, preview: Bool) {
        switch message {
        case .ready:
            isPageReady = true
        case .close:
            close()
        case let .calculated(year, recap):
            recaps.keep(year, recap: recap)
        case let .shareItems(year, items):
            if !preview { Task { await recaps.saveShareItems(year, items: items) } }
        case let .share(name, image):
            share(image, name: name)
        case let .failed(reason):
            ErrorReporter.capture(RecapPageError.page(reason), context: ["operation": "RecapView.message"])
        }
    }

    private func share(_ image: Data, name: String) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
        do {
            try image.write(to: url, options: .atomic)
            card = ExportedArchive(url: url)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "RecapView.share"])
        }
    }
}

/// What the review shows instead of a story: loading, none for the year, or
/// a page that did not load.
struct RecapNotice: View {
    var title: String?
    var message: String?
    var onRetry: (() -> Void)?
    let onClose: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            if let title {
                Text(title)
                    .ledgerType(.title)
            } else {
                ProgressView()
                    .tint(RecapPalette.paper)
                    .accessibilityLabel(L10n.recapLoading)
            }
            if let message {
                Text(message)
                    .ledgerType(.body)
            }
            if let onRetry {
                Button(L10n.recapRetry, action: onRetry)
                    .ledgerType(.button)
                    .foregroundStyle(RecapPalette.sky)
                    .frame(minHeight: Ledger.Metric.touchTarget)
            }
        }
        .multilineTextAlignment(.center)
        .foregroundStyle(RecapPalette.paper)
        .padding(.horizontal, 32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(RecapPalette.ink.ignoresSafeArea())
        .overlay(alignment: .topTrailing) {
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.geist(17, weight: .semibold))
                    .foregroundStyle(RecapPalette.paper)
                    .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget)
            }
            .accessibilityLabel(L10n.close)
            .padding(6)
        }
    }
}
