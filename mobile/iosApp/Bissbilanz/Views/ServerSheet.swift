import SwiftUI

/// The quiet row at the foot of the sign-in screens: which server the app
/// signs in to, and the way to choose another.
struct ServerFooterRow: View {
    @Environment(AuthManager.self) private var authManager
    @State private var showsSheet = false

    var body: some View {
        Button {
            showsSheet = true
        } label: {
            Text(L10n.serverFooter(ServerUrl.displayName(authManager.baseURL)))
                .ledgerType(.label)
                .lineLimit(1)
                .truncationMode(.middle)
        }
        .buttonStyle(.ledgerQuiet)
        .padding(.leading, -4)
        .accessibilityIdentifier("server-footer")
        .sheet(isPresented: $showsSheet) {
            ServerSheet()
                .ledgerSheet()
        }
    }
}

/// Choosing a self-hosted server: the address, a check that it is a Bissbilanz
/// server this app can use, and "Use this server". Only offered while no
/// account is signed in (`AuthManager.useServer` refuses otherwise).
struct ServerSheet: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(\.dismiss) private var dismiss

    @State private var text = ""
    @State private var phase: Phase = .idle
    @State private var checkTask: Task<Void, Never>?

    private enum Phase: Equatable {
        case idle
        case checking
        case problem(String)
        case verified(url: String, info: ServerCheckInfo)
    }

    private var isCustom: Bool {
        authManager.baseURL != BissbilanzAPI.defaultBaseURL
    }

    private var isChecking: Bool {
        phase == .checking
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                LedgerScreenHeader(eyebrow: L10n.appName, title: L10n.serverLabel) {
                    Button(L10n.cancel) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                Text(L10n.serverSheetMessage)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                LedgerLabeledField(L10n.serverAddress) {
                    TextField(L10n.serverAddress, text: $text, prompt: ledgerPrompt(L10n.serverAddressPlaceholder))
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.go)
                        .onSubmit { check() }
                }
                Button(isChecking ? L10n.serverChecking : L10n.serverCheck) {
                    check()
                }
                .buttonStyle(.ledgerSecondaryWide)
                .controlSize(.large)
                .disabled(isChecking || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                result
                if isCustom {
                    Button(L10n.serverUseDefault) {
                        use(nil)
                    }
                    .buttonStyle(.ledgerTertiary)
                    .padding(.leading, -4)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .ledgerScreenBackground()
        .presentationBackground(Ledger.ground)
        .presentationDetents([.medium, .large])
        .task {
            if text.isEmpty, isCustom {
                text = ServerUrl.displayName(authManager.baseURL)
            }
        }
        .onChange(of: text) { _, _ in
            checkTask?.cancel()
            phase = .idle
        }
        .onDisappear { checkTask?.cancel() }
    }

    @ViewBuilder
    private var result: some View {
        switch phase {
        case .idle, .checking:
            EmptyView()
        case let .problem(message):
            LedgerFormNote(message, tint: Ledger.destructive)
        case let .verified(url, info):
            VStack(alignment: .leading, spacing: 0) {
                LedgerValueRow(label: L10n.serverLabel, value: ServerUrl.displayName(url), isNumeric: false)
                if let version = info.version, !version.isEmpty {
                    LedgerValueRow(label: L10n.serverResultVersion, value: version)
                }
                LedgerValueRow(
                    label: L10n.serverResultSignIn,
                    value: info.providers.map(L10n.serverProviderName).joined(separator: ", "),
                    isNumeric: false
                )
            }
            Button(L10n.serverUse) {
                use(url)
            }
            .buttonStyle(.ledgerPrimaryWide)
            .controlSize(.large)
        }
    }

    private func check() {
        let url: String
        switch ServerUrl.normalize(text) {
        case let .failure(error):
            phase = .problem(Self.message(for: error))
            return
        case let .success(normalized):
            url = normalized
        }
        checkTask?.cancel()
        phase = .checking
        checkTask = Task {
            let outcome = await ServerCheck.run(baseURL: url)
            guard !Task.isCancelled else { return }
            switch outcome {
            case let .success(info): phase = .verified(url: url, info: info)
            case let .failure(error): phase = .problem(Self.message(for: error))
            }
        }
    }

    private func use(_ url: String?) {
        if authManager.useServer(url) {
            dismiss()
        } else {
            phase = .problem(L10n.serverChangeBlocked)
        }
    }

    private static func message(for error: ServerUrlError) -> String {
        switch error {
        case .empty: L10n.serverErrorEmpty
        case .invalid: L10n.serverErrorInvalid
        case .insecure: L10n.serverErrorInsecure
        }
    }

    private static func message(for error: ServerCheckError) -> String {
        switch error {
        case .unreachable: L10n.serverErrorUnreachable
        case .redirects: L10n.serverErrorRedirects
        case .notBissbilanz: L10n.serverErrorNotBissbilanz
        case let .tooOld(found, minimum): L10n.serverErrorTooOld(found: found, minimum: minimum)
        case .noProviders: L10n.serverErrorNoProviders
        }
    }
}

/// The non-blocking notice above the tab bar when a self-hosted server is
/// older than this app supports.
struct ServerVersionBanner: View {
    @Environment(ServerVersionMonitor.self) private var monitor

    var body: some View {
        if monitor.showsNotice, let tooOld = monitor.tooOld {
            LedgerNotice(
                L10n.serverTooOldNotice(found: tooOld.found, minimum: tooOld.minimum),
                title: L10n.serverTooOldTitle,
                systemImage: "exclamationmark.triangle",
                tone: .warning
            ) {
                Button(L10n.dismiss) { monitor.dismiss() }
                    .buttonStyle(.ledgerQuiet)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.vertical, 8)
            .background(Ledger.ground)
        }
    }
}
