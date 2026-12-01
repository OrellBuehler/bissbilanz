import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

struct ConnectAssistantView: View {
    @Environment(\.openURL) private var openURL
    @Environment(McpConnectionStatus.self) private var mcpConnectionStatus
    @ScaledMetric(relativeTo: .body) private var qrSize: CGFloat = 180

    private enum CopyTarget: Equatable {
        case serverURL
        case chatGptServerURL
        case installLink
        case claudeCodeCommand
    }

    @State private var copiedTarget: CopyTarget?
    @State private var qrImage: UIImage?
    @State private var isMoreExpanded = false

    /// Permanent Claude directory page for the connector, once the listing is
    /// approved. When set, it replaces the prefilled "add custom connector"
    /// link everywhere (button, copy link, QR code).
    nonisolated static let directoryListingURL: URL? = nil

    nonisolated static let chatGptPluginsURL = URL(string: "https://chatgpt.com/plugins")!

    nonisolated static var serverURL: String {
        "\(BissbilanzAPI.defaultBaseURL)/api/mcp"
    }

    nonisolated static func claudeInstallURL(
        serverURL: String = ConnectAssistantView.serverURL,
        directoryListingURL: URL? = ConnectAssistantView.directoryListingURL
    ) -> URL {
        if let directoryListingURL { return directoryListingURL }
        var components = URLComponents()
        components.scheme = "https"
        components.host = "claude.ai"
        components.path = "/customize/connectors"
        components.percentEncodedQueryItems = [
            URLQueryItem(name: "modal", value: "add-custom-connector"),
            URLQueryItem(name: "connectorName", value: "Bissbilanz"),
            URLQueryItem(name: "connectorUrl", value: percentEncoded(serverURL)),
        ]
        return components.url!
    }

    nonisolated private static func percentEncoded(_ value: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value
    }

    /// Native-resolution QR image (one pixel per module); the view scales it
    /// up with `.interpolation(.none)` so the modules stay sharp.
    nonisolated static func qrCodeImage(for text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        guard let cgImage = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cgImage)
    }

    private var serverURL: String { Self.serverURL }

    private var installURL: URL { Self.claudeInstallURL() }

    private var claudeCodeCommand: String {
        "claude mcp add --transport http bissbilanz \(serverURL)"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                Text(L10n.connectAssistantIntro)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)

                statusSection
                claudeSection
                chatGptSection
                geminiSection
                desktopSection
                moreSection
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.connectAssistantTitle)
        .navigationBarTitleDisplayMode(.inline)
        .task { await mcpConnectionStatus.refresh() }
        .onAppear {
            if qrImage == nil { qrImage = Self.qrCodeImage(for: installURL.absoluteString) }
        }
    }

    private var statusSection: some View {
        LedgerFormSection(L10n.connectAssistantStatusTitle) {
            Image(systemName: mcpConnectionStatus.isConnected ? "checkmark" : "circle.dashed")
                .font(.ledger(.footnote, weight: .semibold))
                .foregroundStyle(mcpConnectionStatus.isConnected ? Ledger.positive : Ledger.secondary)
                .accessibilityHidden(true)
        } content: {
            Text(statusText)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 12)
                .ledgerDivider()
        }
    }

    private var statusText: String {
        mcpConnectionStatus.isConnected
            ? L10n.connectAssistantConnected(mcpConnectionStatus.clientNames)
            : L10n.connectAssistantNotConnected
    }

    private var claudeSection: some View {
        LedgerFormSection(L10n.connectAssistantClaudeTitle, footer: L10n.connectAssistantClaudeNote) {
            Button(L10n.connectAssistantClaudeButton) {
                openURL(installURL)
            }
            .buttonStyle(.ledgerPrimaryWide)
            .controlSize(.large)
            .accessibilityHint(L10n.connectAssistantOpensInBrowser)
            .padding(.top, 14)
        }
    }

    private var chatGptSection: some View {
        LedgerFormSection(L10n.connectAssistantChatGptTitle, footer: L10n.connectAssistantChatGptNote) {
            Text(L10n.connectAssistantChatGptIntro)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 12)
            AssistantStepRow(number: 1, text: L10n.connectAssistantChatGptStep1)
            AssistantStepRow(number: 2, text: L10n.connectAssistantChatGptStep2)
            AssistantStepRow(number: 3, text: L10n.connectAssistantChatGptStep3)
            AssistantStepRow(number: 4, text: L10n.connectAssistantChatGptStep4)
            AssistantStepRow(number: 5, text: L10n.connectAssistantChatGptStep5)
            VStack(spacing: 10) {
                Button(L10n.connectAssistantChatGptOpen) {
                    openURL(Self.chatGptPluginsURL)
                }
                .buttonStyle(.ledgerPrimaryWide)
                .accessibilityHint(L10n.connectAssistantOpensInBrowser)

                Button(copiedTarget == .chatGptServerURL ? L10n.connectAssistantCopied : L10n.connectAssistantCopyUrl) {
                    copy(serverURL, target: .chatGptServerURL)
                }
                .buttonStyle(.ledgerSecondaryWide)
            }
            .controlSize(.large)
            .padding(.top, 16)
        }
    }

    private var geminiSection: some View {
        LedgerFormSection(L10n.connectAssistantGeminiTitle) {
            Text(L10n.connectAssistantGeminiNote)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 12)
        }
    }

    private var desktopSection: some View {
        LedgerFormSection(L10n.connectAssistantDesktopTitle) {
            Text(L10n.connectAssistantDesktopBody)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 12)

            if let qrImage {
                AssistantQRCode(image: qrImage, size: qrSize)
                    .padding(.vertical, 8)
            }

            Button(copiedTarget == .installLink ? L10n.connectAssistantCopied : L10n.connectAssistantCopyLink) {
                copy(installURL.absoluteString, target: .installLink)
            }
            .buttonStyle(.ledgerSecondaryWide)
            .padding(.vertical, 12)

            SettingSubheader(L10n.connectAssistantServerUrlTitle)
            AssistantCopyLine(
                text: serverURL,
                buttonTitle: copiedTarget == .serverURL ? L10n.connectAssistantCopied : L10n.connectAssistantCopy
            ) {
                copy(serverURL, target: .serverURL)
            }
        }
    }

    private var moreSection: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.snappy(duration: 0.2)) { isMoreExpanded.toggle() }
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(L10n.connectAssistantMoreTitle)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    LedgerRowMark(systemImage: isMoreExpanded ? "chevron.up" : "chevron.down")
                }
                .padding(.bottom, 8)
                .overlay(alignment: .bottom) {
                    Rectangle()
                        .fill(Ledger.ink)
                        .frame(height: Ledger.Metric.rule)
                }
                .frame(minHeight: Ledger.Metric.touchTarget, alignment: .bottom)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityAddTraits(.isHeader)

            if isMoreExpanded {
                SettingSubheader(L10n.connectAssistantClaudeCodeTitle)
                AssistantCopyLine(
                    text: claudeCodeCommand,
                    buttonTitle: copiedTarget == .claudeCodeCommand ? L10n.connectAssistantCopied : L10n.connectAssistantCopy
                ) {
                    copy(claudeCodeCommand, target: .claudeCodeCommand)
                }
                LedgerFormNote(L10n.connectAssistantClaudeCodeThenMcp)
                    .padding(.top, 10)
                SettingSubheader(L10n.connectAssistantOtherClientsTitle)
                Text(L10n.connectAssistantOtherClientsBody)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func copy(_ text: String, target: CopyTarget) {
        UIPasteboard.general.string = text
        copiedTarget = target
        Task {
            try? await Task.sleep(for: .seconds(2))
            if copiedTarget == target { copiedTarget = nil }
        }
    }
}

/// One numbered step: the number in mono on the left, the instruction beside
/// it, a hairline under it.
private struct AssistantStepRow: View {
    let number: Int
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            Text(verbatim: "\(number)")
                .ledgerType(.rowValueStrong)
                .foregroundStyle(Ledger.ink)
                .frame(minWidth: 14, alignment: .leading)
            Text(text)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 10)
        .ledgerDivider()
        .accessibilityElement(children: .combine)
    }
}

/// A value to paste elsewhere (an address, a command) in mono, selectable,
/// with a small outlined Copy button beside it.
private struct AssistantCopyLine: View {
    let text: String
    let buttonTitle: String
    let onCopy: () -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Text(text)
                .ledgerType(.meta)
                .foregroundStyle(Ledger.ink)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(buttonTitle, action: onCopy)
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.vertical, 10)
        .ledgerDivider()
    }
}

/// The install link as a QR code: black modules on a white quiet zone in both
/// themes, since scanners need the dark-on-light code.
private struct AssistantQRCode: View {
    let image: UIImage
    let size: CGFloat

    private static var paper: Color {
        Color(uiColor: Ledger.UI.ground.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)))
    }

    var body: some View {
        Image(uiImage: image)
            .interpolation(.none)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .padding(12)
            .background(Self.paper, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                    .strokeBorder(Ledger.hairline, lineWidth: Ledger.Metric.hairline)
            }
            .frame(maxWidth: .infinity)
            .accessibilityLabel(L10n.connectAssistantQrLabel)
            .accessibilityAddTraits(.isImage)
    }
}
