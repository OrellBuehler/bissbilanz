import SwiftUI
import UIKit

// The views of voice input (`VoiceInputController`): the action that starts
// it, and the raised block that shows it running or a note on why it could
// not. Shown only where an engine can transcribe the app language, so a
// device without one looks as it did before (the keyboard's own dictation key
// is always there).

/// "Speak" with a microphone, in the accent, for a section header.
struct VoiceInputAction: View {
    let voice: VoiceInputController
    let onText: (String) -> Void

    var body: some View {
        if voice.isOffered, !voice.phase.isActive {
            LedgerSectionAction(
                title: L10n.voiceInputSpeak,
                systemImage: "mic",
                accessibilityLabel: L10n.voiceInputSpeakAccessibility
            ) {
                VoiceInputKeyboard.dismiss()
                voice.start(onText: onText)
            }
        }
    }
}

/// The microphone as a 44 icon button, beside a field.
struct VoiceInputMicButton: View {
    let voice: VoiceInputController
    let onText: (String) -> Void

    var body: some View {
        Button {
            VoiceInputKeyboard.dismiss()
            voice.start(onText: onText)
        } label: {
            LedgerIconGlyph(systemImage: "mic")
        }
        .buttonStyle(.ledgerPress)
        .disabled(voice.phase.isActive)
        .accessibilityLabel(L10n.voiceInputSpeakAccessibility)
    }
}

/// Voice input while it runs, as the raised block: starting, the model
/// download with its bar, the text as it is heard (finalized in ink, the
/// tentative rest in the secondary colour) with Cancel and Done, finishing.
/// After a failure, the note on why.
struct VoiceInputPanel: View {
    let voice: VoiceInputController
    var bleeds = true

    private var language: String {
        VoiceLocale.languageName(of: voice.spokenLocale ?? VoiceLocale.spoken())
    }

    var body: some View {
        switch voice.phase {
        case .idle:
            EmptyView()
        case .preparing:
            VoiceInputStartingBlock(voice: voice, bleeds: bleeds)
        case let .downloading(fraction):
            VoiceInputDownloadBlock(voice: voice, language: language, fraction: fraction, bleeds: bleeds)
        case .listening, .finishing:
            VoiceInputListeningBlock(voice: voice, language: language, bleeds: bleeds)
        case let .failed(error):
            VoiceInputFailureNote(error: error, language: language)
        }
    }
}

private struct VoiceInputStartingBlock: View {
    let voice: VoiceInputController
    let bleeds: Bool

    var body: some View {
        LedgerExpandedRow(bleeds: bleeds) {
            VoiceInputProgressLine(text: L10n.voiceInputStarting)
            Button(L10n.cancel) { voice.cancel() }
                .buttonStyle(.ledgerSecondaryWide)
        }
    }
}

private struct VoiceInputDownloadBlock: View {
    let voice: VoiceInputController
    let language: String
    let fraction: Double
    let bleeds: Bool

    var body: some View {
        LedgerExpandedRow(bleeds: bleeds) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(L10n.voiceInputDownloading(language))
                        .ledgerType(.labelMedium)
                        .foregroundStyle(Ledger.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(MacroFormat.percent(fraction * 100))
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.secondary)
                }
                .accessibilityElement(children: .combine)
                LedgerBar(value: fraction, tint: Ledger.accent, height: 4)
            }
            LedgerFormNote(L10n.voiceInputDownloadNote)
            Button(L10n.cancel) { voice.cancel() }
                .buttonStyle(.ledgerSecondaryWide)
        }
    }
}

private struct VoiceInputListeningBlock: View {
    let voice: VoiceInputController
    let language: String
    let bleeds: Bool

    @ScaledMetric(relativeTo: .footnote) private var markSize: CGFloat = 13

    private var heard: AttributedString {
        var finalized = AttributedString(voice.transcript.finalized)
        finalized.foregroundColor = Ledger.ink
        var tentative = AttributedString(voice.transcript.volatileTail)
        tentative.foregroundColor = Ledger.secondary
        return finalized + tentative
    }

    var body: some View {
        LedgerExpandedRow(bleeds: bleeds) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: "mic.fill")
                    .font(.system(size: markSize, weight: .semibold))
                    .foregroundStyle(Ledger.accent)
                    .accessibilityHidden(true)
                Text(L10n.voiceInputListening(language))
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
            }
            Group {
                if voice.transcript.isEmpty {
                    Text(L10n.voiceInputPrompt)
                        .foregroundStyle(Ledger.secondary)
                } else {
                    Text(heard)
                }
            }
            .ledgerType(.body)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            if voice.phase == .finishing {
                VoiceInputProgressLine(text: L10n.voiceInputFinishing)
            } else {
                HStack(spacing: 10) {
                    Button(L10n.cancel) { voice.cancel() }
                        .buttonStyle(.ledgerSecondaryWide)
                    Button(L10n.done) { voice.stop() }
                        .buttonStyle(.ledgerPrimaryWide)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct VoiceInputProgressLine: View {
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            ProgressView()
            Text(text)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct VoiceInputFailureNote: View {
    let error: VoiceInputError
    let language: String

    private var opensSettings: Bool {
        error == .microphoneDenied || error == .speechRecognitionDenied
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LedgerFormNote(L10n.voiceInputError(error, language: language), systemImage: "mic.slash")
            if opensSettings {
                Button(L10n.openSettings) {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .buttonStyle(.ledgerSecondary)
            }
        }
    }
}

enum VoiceInputKeyboard {
    /// Voice input fills the field itself, and the keyboard would cover the
    /// block that shows it.
    @MainActor
    static func dismiss() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}
