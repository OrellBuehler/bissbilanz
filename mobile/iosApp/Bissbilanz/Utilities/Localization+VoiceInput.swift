import Foundation

// Strings for voice input (`VoiceInputController`, `VoiceInputViews`): the
// microphone action, the listening and download states and why voice input
// could not run. Kept in their own file to avoid merge conflicts in the
// shared Localization.swift; same `localized` helper, re-declared privately.
extension L10n {
    static var voiceInputSpeak: String {
        localized("voice_input_speak", en: "Speak", de: "Sprechen")
    }

    static var voiceInputSpeakAccessibility: String {
        localized("voice_input_speak_accessibility", en: "Speak instead of typing", de: "Sprechen statt tippen")
    }

    static func voiceInputListening(_ language: String) -> String {
        localized("voice_input_listening", en: "Listening · \(language)", de: "Hört zu · \(language)")
    }

    static var voiceInputPrompt: String {
        localized("voice_input_prompt", en: "Start speaking.", de: "Sprich jetzt.")
    }

    static var voiceInputStarting: String {
        localized("voice_input_starting", en: "Starting…", de: "Wird gestartet…")
    }

    static var voiceInputFinishing: String {
        localized("voice_input_finishing", en: "Finishing…", de: "Wird abgeschlossen…")
    }

    static func voiceInputDownloading(_ language: String) -> String {
        localized(
            "voice_input_downloading",
            en: "Downloading the speech model for \(language)",
            de: "Sprachmodell für \(language) wird geladen"
        )
    }

    static var voiceInputDownloadNote: String {
        localized(
            "voice_input_download_note",
            en: "Only needed once. Speech is turned into text on this iPhone.",
            de: "Nur einmal nötig. Die Sprache wird auf diesem iPhone in Text umgewandelt."
        )
    }

    static var voiceInputMicrophoneDenied: String {
        localized(
            "voice_input_microphone_denied",
            en: "Bissbilanz can't use the microphone. Allow it in Settings to speak instead of typing.",
            de: "Bissbilanz darf das Mikrofon nicht verwenden. Erlaube es in den Einstellungen, um zu sprechen statt zu tippen."
        )
    }

    static var voiceInputSpeechRecognitionDenied: String {
        localized(
            "voice_input_speech_recognition_denied",
            en: "Speech recognition is off for Bissbilanz. Allow it in Settings to speak instead of typing.",
            de: "Die Spracherkennung ist für Bissbilanz ausgeschaltet. Erlaube sie in den Einstellungen, um zu sprechen statt zu tippen."
        )
    }

    static var voiceInputSpeechRecognitionRestricted: String {
        localized(
            "voice_input_speech_recognition_restricted",
            en: "Speech recognition is restricted on this iPhone, for example by Screen Time.",
            de: "Die Spracherkennung ist auf diesem iPhone eingeschränkt, zum Beispiel durch Bildschirmzeit."
        )
    }

    static func voiceInputInserted(_ text: String) -> String {
        localized("voice_input_inserted", en: "Added: \(text)", de: "Eingefügt: \(text)")
    }

    static func voiceInputUnsupported(_ language: String) -> String {
        localized(
            "voice_input_unsupported",
            en: "Voice input in \(language) isn't available on this iPhone. The dictation key on the keyboard still works.",
            de: "Spracheingabe auf \(language) ist auf diesem iPhone nicht verfügbar. Die Diktiertaste der Tastatur funktioniert weiterhin."
        )
    }

    static func voiceInputModelUnavailable(_ language: String) -> String {
        localized(
            "voice_input_model_unavailable",
            en: "The speech model for \(language) isn't on this iPhone yet and can't be downloaded right now. " +
                "Try again when you're online, or use the dictation key on the keyboard.",
            de: "Das Sprachmodell für \(language) ist noch nicht auf diesem iPhone und kann gerade nicht geladen werden. " +
                "Versuche es mit Internetverbindung erneut oder nutze die Diktiertaste der Tastatur."
        )
    }

    static var voiceInputAudioUnavailable: String {
        localized(
            "voice_input_audio_unavailable",
            en: "The microphone is in use by a call or another app. Try again when it's free.",
            de: "Das Mikrofon wird gerade von einem Anruf oder einer anderen App verwendet. Versuche es später erneut."
        )
    }

    static var voiceInputNothingHeard: String {
        localized(
            "voice_input_nothing_heard",
            en: "Didn't catch anything. Try again.",
            de: "Nichts verstanden. Versuche es erneut."
        )
    }

    static var voiceInputFailed: String {
        localized(
            "voice_input_failed",
            en: "Voice input stopped unexpectedly. Try again, or use the dictation key on the keyboard.",
            de: "Die Spracheingabe wurde unerwartet beendet. Versuche es erneut oder nutze die Diktiertaste der Tastatur."
        )
    }

    static func voiceInputError(_ error: VoiceInputError, language: String) -> String {
        switch error {
        case .microphoneDenied: voiceInputMicrophoneDenied
        case .speechRecognitionDenied: voiceInputSpeechRecognitionDenied
        case .speechRecognitionRestricted: voiceInputSpeechRecognitionRestricted
        case .unsupportedLanguage: voiceInputUnsupported(language)
        case .modelUnavailable: voiceInputModelUnavailable(language)
        case .audioUnavailable: voiceInputAudioUnavailable
        case .nothingHeard: voiceInputNothingHeard
        case .failed: voiceInputFailed
        }
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
