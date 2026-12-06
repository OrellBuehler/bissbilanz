import AVFoundation
import Foundation

// The pieces of voice input every engine and the controller share: what an
// engine reports, what can go wrong, the transcript being built, the spoken
// language and which engines a device gets. Plain types, so the tests drive
// `VoiceInputController` with a fake engine.

/// What a running engine reports, in order: a model download first if one is
/// needed, `listening` once the microphone runs, then the text.
enum VoiceTranscriptUpdate: Equatable, Sendable {
    /// The speech model is downloading; the fraction done, 0 to 1.
    case downloading(Double)
    case listening
    /// Tentative text after everything finalized so far; replaces the last one.
    case volatile(String)
    /// A finalized stretch of text, appended to the transcript.
    case final(String)
}

enum VoiceInputError: Error, Equatable, Sendable {
    case microphoneDenied
    case speechRecognitionDenied
    /// Screen Time or a device profile blocks speech recognition; Settings
    /// in the app cannot change that.
    case speechRecognitionRestricted
    /// The engine cannot transcribe the spoken language on this device.
    case unsupportedLanguage
    /// The speech model is not on the device and cannot be downloaded now.
    case modelUnavailable
    /// The microphone could not be opened (a call or another app holds it).
    case audioUnavailable
    case nothingHeard
    case failed(String)

    init(_ error: any Error) {
        if let voice = error as? VoiceInputError {
            self = voice
        } else {
            self = .failed(ErrorReporter.reason(for: error))
        }
    }

    /// How a stream of results that ended with `error` ends the updates: as
    /// the end of the text (nil) only when the engine cancelled it itself. A
    /// failing analysis ends every results stream with its error or with a
    /// `CancellationError`, which is then a failure like any other.
    static func ending(_ error: any Error, cancelledByEngine: Bool) -> VoiceInputError? {
        if cancelledByEngine {
            return nil
        }
        if error is CancellationError {
            return .failed("results ended early")
        }
        return VoiceInputError(error)
    }

    /// Whether the next engine may still succeed where this one failed. The
    /// microphone and the user's choices are the same for every engine, and a
    /// model that cannot be downloaded now (offline) would not help the
    /// on-device `SFSpeechRecognizer` either.
    var triesNextEngine: Bool {
        switch self {
        case .unsupportedLanguage, .failed: true
        case .microphoneDenied, .speechRecognitionDenied, .speechRecognitionRestricted, .modelUnavailable,
             .audioUnavailable, .nothingHeard: false
        }
    }

    var telemetryReason: String {
        switch self {
        case .microphoneDenied: "microphone_denied"
        case .speechRecognitionDenied: "speech_recognition_denied"
        case .speechRecognitionRestricted: "speech_recognition_restricted"
        case .unsupportedLanguage: "unsupported_language"
        case .modelUnavailable: "model_unavailable"
        case .audioUnavailable: "audio_unavailable"
        case .nothingHeard: "nothing_heard"
        case let .failed(reason): "failed: \(reason)"
        }
    }
}

enum VoiceEngineKind: String, Sendable {
    /// `SpeechAnalyzer` with `SpeechTranscriber` or `DictationTranscriber`, iOS 26+.
    case analyzer
    /// `SFSpeechRecognizer`, on-device only.
    case recognizer
}

/// One way of turning the microphone into text. `transcribe` returns at once;
/// setup (a model download) happens inside the stream. One transcription at a
/// time: `transcribe` cancels the one before, and `finish` and `cancel` act on
/// the current one synchronously, so a call that belongs to an earlier one can
/// never reach a newer one, and nothing of an engine outlives `cancel()` (the
/// microphone is off and the audio session released when it returns).
@MainActor
protocol VoiceTranscriptionEngine: AnyObject, Sendable {
    var kind: VoiceEngineKind { get }
    func supports(_ locale: Locale) async -> Bool
    /// Asks for the permissions the engine needs beyond the microphone;
    /// nil when it may run. Called before the controller's watchdog runs, so
    /// a permission alert can take as long as the user needs.
    func authorize() async -> VoiceInputError?
    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error>
    /// Stops the microphone; the stream ends after the last final result.
    func finish()
    /// Stops at once; the stream ends without further results.
    func cancel()
}

@MainActor
protocol VoicePermissions: Sendable {
    func microphoneGranted() async -> Bool
}

struct SystemVoicePermissions: VoicePermissions {
    func microphoneGranted() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            return true
        case .denied:
            return false
        case .undetermined:
            return await AVAudioApplication.requestRecordPermission()
        @unknown default:
            return false
        }
    }
}

/// The text heard so far: finalized stretches, then the volatile tail.
struct VoiceTranscript: Equatable {
    private(set) var finalized = ""
    private(set) var volatile = ""

    var text: String {
        Self.join(finalized, volatile)
    }

    var isEmpty: Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// The part of `text` after `finalized`, separator included.
    var volatileTail: String {
        String(text.dropFirst(finalized.count))
    }

    mutating func show(_ tentative: String) {
        volatile = tentative
    }

    mutating func commit(_ segment: String) {
        finalized = Self.join(finalized, segment)
        volatile = ""
    }

    /// `tail` after `head`, with one space between them unless `head` already
    /// ends in whitespace or `tail` starts with punctuation. `head` is kept as
    /// it is, so dictated text appends to what was typed.
    static func join(_ head: String, _ tail: String) -> String {
        let addition = tail.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !addition.isEmpty else { return head }
        guard let last = head.last else { return addition }
        if last.isWhitespace || addition.first.map(Self.attachesToPrevious) == true {
            return head + addition
        }
        return head + " " + addition
    }

    private static func attachesToPrevious(_ character: Character) -> Bool {
        switch character {
        case ",", ".", ";", ":", "!", "?", ")": true
        default: false
        }
    }
}

/// The language voice input listens for: the app language, in the region the
/// user prefers for it (de-CH, en-GB), else its main region.
enum VoiceLocale {
    static func spoken(
        app: AppLocale = L10n.currentLocale,
        preferredLanguages: [String] = Locale.preferredLanguages,
        current: Locale = .current
    ) -> Locale {
        let language = app.rawValue
        for identifier in preferredLanguages {
            let preferred = Locale(identifier: identifier)
            guard preferred.language.languageCode?.identifier == language else { continue }
            if let region = preferred.region?.identifier {
                return Locale(identifier: "\(language)-\(region)")
            }
            break
        }
        if current.language.languageCode?.identifier == language, let region = current.region?.identifier {
            return Locale(identifier: "\(language)-\(region)")
        }
        return standard(for: app)
    }

    static func standard(for app: AppLocale) -> Locale {
        switch app {
        case .en: Locale(identifier: "en-US")
        case .de: Locale(identifier: "de-DE")
        }
    }

    /// The main region of `locale`'s language, for engines that have no model
    /// for its region.
    static func standard(for locale: Locale) -> Locale {
        let language = locale.language.languageCode?.identifier ?? AppLocale.en.rawValue
        return standard(for: AppLocale(rawValue: language) ?? .en)
    }

    /// `locale`, then its language's main region.
    static func candidates(for locale: Locale) -> [Locale] {
        let main = standard(for: locale)
        return main.identifier == locale.identifier ? [locale] : [locale, main]
    }

    /// The language's name in the app language ("German", "Deutsch").
    static func languageName(of locale: Locale, in app: AppLocale = L10n.currentLocale) -> String {
        let code = locale.language.languageCode?.identifier ?? locale.identifier
        return Locale(identifier: app.rawValue).localizedString(forLanguageCode: code) ?? code
    }
}

/// The engines a device gets, best first: the iOS 26 analyzer where the OS has
/// it, then `SFSpeechRecognizer`, which is all an older OS gets.
enum VoiceEngines {
    static func kinds(analyzerAvailable: Bool) -> [VoiceEngineKind] {
        analyzerAvailable ? [.analyzer, .recognizer] : [.recognizer]
    }

    static var analyzerAvailable: Bool {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            return true
        }
        #endif
        return false
    }

    @MainActor
    static func standard() -> [any VoiceTranscriptionEngine] {
        kinds(analyzerAvailable: analyzerAvailable).map { engine($0) }
    }

    @MainActor
    private static func engine(_ kind: VoiceEngineKind) -> any VoiceTranscriptionEngine {
        switch kind {
        case .analyzer:
            #if compiler(>=6.2)
            if #available(iOS 26.0, *) {
                return SpeechAnalyzerVoiceEngine()
            }
            #endif
            return SpeechRecognizerVoiceEngine()
        case .recognizer:
            return SpeechRecognizerVoiceEngine()
        }
    }
}
