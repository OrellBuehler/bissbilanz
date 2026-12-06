import AVFoundation
@testable import Bissbilanz
import Foundation
import Testing
import UIKit

/// A scripted engine: the test yields its updates and decides what finishing does.
@MainActor
private final class FakeVoiceEngine: VoiceTranscriptionEngine {
    let kind: VoiceEngineKind
    var supported: Bool
    /// What `finish()` does with the stream; ends it when nil.
    var onFinish: ((AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation) -> Void)?
    private(set) var continuation: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation?
    private(set) var locales: [Locale] = []
    private(set) var finishCount = 0
    private(set) var cancelCount = 0

    init(_ kind: VoiceEngineKind, supported: Bool = true) {
        self.kind = kind
        self.supported = supported
    }

    func supports(_: Locale) async -> Bool {
        supported
    }

    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error> {
        locales.append(locale)
        let (stream, continuation) = AsyncThrowingStream.makeStream(of: VoiceTranscriptUpdate.self)
        self.continuation = continuation
        return stream
    }

    func finish() async {
        finishCount += 1
        guard let continuation else { return }
        if let onFinish {
            onFinish(continuation)
        } else {
            continuation.finish()
        }
    }

    func cancel() async {
        cancelCount += 1
        continuation?.finish()
    }

    func send(_ updates: VoiceTranscriptUpdate...) {
        for update in updates {
            continuation?.yield(update)
        }
    }

    func fail(_ error: VoiceInputError) {
        continuation?.finish(throwing: error)
    }
}

private struct FakeVoicePermissions: VoicePermissions {
    var granted = true

    func microphoneGranted() async -> Bool {
        granted
    }
}

/// "de-CH", whichever separator Foundation keeps in the identifier.
private func languageTag(_ locale: Locale?) -> String? {
    guard let language = locale?.language.languageCode?.identifier,
          let region = locale?.region?.identifier
    else { return nil }
    return "\(language)-\(region)"
}

@Suite("Voice input")
@MainActor
struct VoiceInputControllerTests {
    private static let patient = VoiceInputController.Timing(
        startTimeout: .seconds(60),
        noSpeechTimeout: .seconds(60),
        silenceTimeout: .seconds(60),
        maxDuration: .seconds(120),
        finishTimeout: .seconds(60)
    )

    private final class Delivered {
        var texts: [String] = []
    }

    private func controller(
        _ engines: [FakeVoiceEngine],
        microphone: Bool = true,
        locale: Locale = Locale(identifier: "en-US"),
        timing: VoiceInputController.Timing = patient
    ) -> VoiceInputController {
        VoiceInputController(
            engines: engines,
            permissions: FakeVoicePermissions(granted: microphone),
            locale: { locale },
            timing: timing
        )
    }

    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0 ..< 300 where !condition() {
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    private func startListening(_ voice: VoiceInputController, _ engine: FakeVoiceEngine) async throws -> Delivered {
        let delivered = Delivered()
        voice.start { delivered.texts.append($0) }
        try await waitUntil { engine.continuation != nil }
        engine.send(.listening)
        try await waitUntil { voice.phase == .listening }
        #expect(voice.phase == .listening)
        return delivered
    }

    // MARK: - Engine selection

    @Test("Below iOS 26 only SFSpeechRecognizer is offered, from 26 the analyzer comes first")
    func engineKindsPerOS() {
        #expect(VoiceEngines.kinds(analyzerAvailable: false) == [.recognizer])
        #expect(VoiceEngines.kinds(analyzerAvailable: true) == [.analyzer, .recognizer])
    }

    @Test("This OS gets the analyzer first and the recognizer as the fallback")
    func standardEnginesOnThisOS() throws {
        try #require(VoiceEngines.analyzerAvailable, "The test simulator runs iOS 26 or later")
        let engines = VoiceEngines.standard()
        #expect(engines.map { $0.kind } == [.analyzer, .recognizer])
        #expect(engines.last is SpeechRecognizerVoiceEngine)
    }

    @Test("A device or language the analyzer does not support uses the recognizer")
    func unsupportedAnalyzerUsesRecognizer() async throws {
        let analyzer = FakeVoiceEngine(.analyzer, supported: false)
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        _ = try await startListening(voice, recognizer)
        #expect(analyzer.locales.isEmpty)
        #expect(voice.engineKind == .recognizer)
        voice.cancel()
    }

    @Test("The microphone is offered only when an engine supports the language")
    func offeredWhenSupported() async {
        let voice = controller([FakeVoiceEngine(.analyzer, supported: false), FakeVoiceEngine(.recognizer)])
        await voice.refreshAvailability()
        #expect(voice.isOffered)

        let none = controller([FakeVoiceEngine(.analyzer, supported: false), FakeVoiceEngine(.recognizer, supported: false)])
        await none.refreshAvailability()
        #expect(!none.isOffered)
    }

    @Test("No engine for the language explains that instead of listening")
    func noEngineForLanguage() async throws {
        let voice = controller([FakeVoiceEngine(.recognizer, supported: false)])
        voice.start { _ in }
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.unsupportedLanguage))
    }

    @Test("The engine is asked for the spoken language")
    func passesSpokenLocale() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine], locale: Locale(identifier: "de-CH"))
        _ = try await startListening(voice, engine)
        #expect(engine.locales.map { languageTag($0) } == ["de-CH"])
        #expect(languageTag(voice.spokenLocale) == "de-CH")
        voice.cancel()
    }

    // MARK: - Permissions and models

    @Test("A denied microphone starts no engine and says so")
    func microphoneDenied() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine], microphone: false)
        voice.start { _ in }
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.microphoneDenied))
        #expect(engine.locales.isEmpty)
    }

    @Test("A model download shows its progress, then listening begins")
    func downloadThenListen() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        voice.start { _ in }
        try await waitUntil { engine.continuation != nil }
        engine.send(.downloading(0.25))
        try await waitUntil { voice.phase == .downloading(0.25) }
        #expect(voice.phase == .downloading(0.25))
        engine.send(.downloading(0.75))
        try await waitUntil { voice.phase == .downloading(0.75) }
        engine.send(.listening)
        try await waitUntil { voice.phase == .listening }
        #expect(voice.phase == .listening)
        voice.cancel()
    }

    @Test("Cancelling a download stops waiting for it")
    func cancelDownload() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        voice.start { _ in }
        try await waitUntil { engine.continuation != nil }
        engine.send(.downloading(0.1))
        try await waitUntil { voice.phase == .downloading(0.1) }
        voice.stop()
        #expect(voice.phase == .idle)
        try await waitUntil { engine.cancelCount == 1 }
        #expect(engine.cancelCount == 1)
    }

    @Test("A model that cannot be installed is explained, not retried with the recognizer")
    func modelUnavailableExplains() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        voice.start { _ in }
        try await waitUntil { analyzer.continuation != nil }
        analyzer.send(.downloading(0))
        analyzer.fail(.modelUnavailable)
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.modelUnavailable))
        #expect(recognizer.locales.isEmpty)
    }

    @Test("An analyzer failure before anything was heard falls back to the recognizer")
    func failureFallsBack() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        let delivered = Delivered()
        voice.start { delivered.texts.append($0) }
        try await waitUntil { analyzer.continuation != nil }
        analyzer.fail(.failed("insufficient resources"))
        try await waitUntil { recognizer.continuation != nil }
        #expect(analyzer.cancelCount == 1)
        #expect(voice.engineKind == .recognizer)
        recognizer.send(.listening, .final("Toast."))
        try await waitUntil { voice.transcript.finalized == "Toast." }
        voice.stop()
        try await waitUntil { delivered.texts == ["Toast."] }
        #expect(delivered.texts == ["Toast."])
        #expect(voice.phase == .idle)
    }

    @Test("A failure after speech keeps what was heard")
    func failureAfterSpeechKeepsText() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        let delivered = try await startListening(voice, analyzer)
        analyzer.send(.final("Two eggs."), .volatile("and"))
        try await waitUntil { voice.transcript.volatile == "and" }
        analyzer.fail(.failed("internal"))
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(delivered.texts == ["Two eggs. and"])
        #expect(recognizer.locales.isEmpty)
        #expect(voice.phase == .idle)
    }

    @Test("A setup that never answers moves on to the next engine")
    func startTimeoutFallsBack() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        let recognizer = FakeVoiceEngine(.recognizer)
        var timing = Self.patient
        timing.startTimeout = .milliseconds(50)
        let voice = controller([analyzer, recognizer], timing: timing)
        voice.start { _ in }
        try await waitUntil { recognizer.continuation != nil }
        #expect(analyzer.cancelCount >= 1)
        #expect(voice.engineKind == .recognizer)
        voice.cancel()
    }

    // MARK: - Results

    @Test("Volatile text is replaced, final text appended, and the whole is handed over on Done")
    func volatileThenFinal() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        engine.onFinish = { continuation in
            continuation.yield(.final("And toast."))
            continuation.finish()
        }
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)

        engine.send(.volatile("two"), .volatile("two eggs"))
        try await waitUntil { voice.transcript.volatile == "two eggs" }
        #expect(voice.transcript.finalized.isEmpty)
        #expect(voice.transcript.text == "two eggs")

        engine.send(.final("Two eggs."))
        try await waitUntil { voice.transcript.finalized == "Two eggs." }
        #expect(voice.transcript.volatile.isEmpty)

        engine.send(.volatile("and toast"))
        try await waitUntil { voice.transcript.volatile == "and toast" }
        #expect(voice.transcript.text == "Two eggs. and toast")
        #expect(voice.transcript.volatileTail == " and toast")

        voice.stop()
        #expect(voice.phase == .finishing)
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(engine.finishCount == 1)
        #expect(delivered.texts == ["Two eggs. And toast."])
        #expect(voice.phase == .idle)
    }

    @Test("Done with nothing heard says so")
    func nothingHeard() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)
        voice.stop()
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.nothingHeard))
        #expect(delivered.texts.isEmpty)
        voice.dismissFailure()
        #expect(voice.phase == .idle)
    }

    @Test("Cancel mid-utterance drops the text and ignores the engine afterwards")
    func cancelMidUtterance() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)
        engine.send(.volatile("two eg"))
        try await waitUntil { voice.transcript.volatile == "two eg" }

        voice.cancel()
        #expect(voice.phase == .idle)
        #expect(voice.transcript.isEmpty)
        try await waitUntil { engine.cancelCount == 1 }
        engine.send(.final("Two eggs."))
        try await Task.sleep(for: .milliseconds(50))
        #expect(delivered.texts.isEmpty)
        #expect(voice.phase == .idle)

        let again = Delivered()
        voice.start { again.texts.append($0) }
        try await waitUntil { engine.locales.count == 2 }
        #expect(voice.phase.isActive)
        voice.cancel()
    }

    @Test("An interruption ends listening and keeps what was heard")
    func interruptionKeepsText() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)
        engine.send(.final("Two eggs"))
        try await waitUntil { voice.transcript.finalized == "Two eggs" }

        voice.interrupt()
        #expect(voice.phase == .finishing)
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(engine.finishCount == 1)
        #expect(delivered.texts == ["Two eggs"])
    }

    @Test("A pause after speaking ends listening")
    func silenceEndsListening() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        var timing = Self.patient
        timing.silenceTimeout = .milliseconds(50)
        let voice = controller([engine], timing: timing)
        let delivered = try await startListening(voice, engine)
        engine.send(.final("Banana"))
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(engine.finishCount == 1)
        #expect(delivered.texts == ["Banana"])
    }

    @Test("Listening ends at the time limit even while speech goes on")
    func maxDurationEndsListening() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        var timing = Self.patient
        timing.maxDuration = .milliseconds(150)
        let voice = controller([engine], timing: timing)
        let delivered = try await startListening(voice, engine)
        engine.send(.final("Two eggs"))
        for word in ["and", "and toast", "and toast with", "and toast with butter"] {
            engine.send(.volatile(word))
            try await Task.sleep(for: .milliseconds(20))
        }
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(engine.finishCount == 1)
        #expect(delivered.texts.first?.hasPrefix("Two eggs and") == true)
    }

    @Test("Without a last result in time, what was heard is kept")
    func finishTimeoutKeepsText() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        engine.onFinish = { _ in }
        var timing = Self.patient
        timing.finishTimeout = .milliseconds(50)
        let voice = controller([engine], timing: timing)
        let delivered = try await startListening(voice, engine)
        engine.send(.final("Two eggs"), .volatile("and toast"))
        try await waitUntil { voice.transcript.volatile == "and toast" }
        voice.stop()
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(engine.cancelCount == 1)
        #expect(delivered.texts == ["Two eggs and toast"])
    }

    @Test("The audio interruptions that end listening")
    func interruptionNotifications() {
        func note(_ name: Notification.Name, _ info: [AnyHashable: Any]? = nil) -> Notification {
            Notification(name: name, object: nil, userInfo: info)
        }
        let began = note(AVAudioSession.interruptionNotification, [
            AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.began.rawValue,
        ])
        let ended = note(AVAudioSession.interruptionNotification, [
            AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.ended.rawValue,
        ])
        let unplugged = note(AVAudioSession.routeChangeNotification, [
            AVAudioSessionRouteChangeReasonKey: AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue,
        ])
        let category = note(AVAudioSession.routeChangeNotification, [
            AVAudioSessionRouteChangeReasonKey: AVAudioSession.RouteChangeReason.categoryChange.rawValue,
        ])
        #expect(VoiceInterruptionObserver.endsListening(began))
        #expect(!VoiceInterruptionObserver.endsListening(ended))
        #expect(VoiceInterruptionObserver.endsListening(unplugged))
        #expect(!VoiceInterruptionObserver.endsListening(category))
        #expect(VoiceInterruptionObserver.endsListening(note(UIApplication.didEnterBackgroundNotification)))
        #expect(VoiceInterruptionObserver.endsListening(note(AVAudioSession.mediaServicesWereResetNotification)))
    }
}

@Suite("Voice input text")
struct VoiceInputTextTests {
    @Test("Heard text joins what is there with one space, punctuation attached")
    func join() {
        #expect(VoiceTranscript.join("", "  two eggs ") == "two eggs")
        #expect(VoiceTranscript.join("2 eggs", "and toast") == "2 eggs and toast")
        #expect(VoiceTranscript.join("2 eggs ", "and toast") == "2 eggs and toast")
        #expect(VoiceTranscript.join("2 eggs\n", "toast") == "2 eggs\ntoast")
        #expect(VoiceTranscript.join("Two eggs", ", toast.") == "Two eggs, toast.")
        #expect(VoiceTranscript.join("Two eggs", "   ") == "Two eggs")
    }

    @Test("A recognizer that keeps the whole transcript reports it as one segment")
    func recognizerContinuous() {
        var segments = RecognizerSegments()
        #expect(segments.update(text: "two", endsSegment: false) == [.volatile("two")])
        #expect(segments.update(text: "two eggs", endsSegment: false) == [.volatile("two eggs")])
        #expect(segments.update(text: "Two eggs.", endsSegment: true) == [.final("Two eggs.")])
    }

    @Test("A recognizer that starts over after a pause keeps the earlier segment")
    func recognizerStartsOver() {
        var segments = RecognizerSegments()
        var transcript = VoiceTranscript()
        for (text, ends) in [("Two eggs.", true), ("And toast", false), ("And toast.", true), ("And toast.", true)] {
            for update in segments.update(text: text, endsSegment: ends) {
                switch update {
                case let .final(segment): transcript.commit(segment)
                case let .volatile(tentative): transcript.show(tentative)
                case .listening, .downloading: break
                }
            }
        }
        #expect(transcript.text == "Two eggs. And toast.")
    }

    @Test("A recognizer that repeats the earlier segment has it taken off")
    func recognizerRepeats() {
        var segments = RecognizerSegments()
        #expect(segments.update(text: "Two eggs", endsSegment: true) == [.final("Two eggs")])
        #expect(segments.update(text: "Two eggs and toast", endsSegment: false) == [.volatile(" and toast")])
        #expect(segments.update(text: "Two eggs and toast.", endsSegment: true) == [.final(" and toast.")])
    }

    @Test("The spoken language follows the app language in the user's region")
    func spokenLocale() {
        func spoken(_ app: AppLocale, _ preferred: [String], _ current: String) -> String? {
            languageTag(VoiceLocale.spoken(app: app, preferredLanguages: preferred, current: Locale(identifier: current)))
        }
        #expect(spoken(.de, ["en-US", "de-CH"], "en_US") == "de-CH")
        #expect(spoken(.en, ["en-GB", "de-DE"], "de_DE") == "en-GB")
        #expect(spoken(.de, ["de"], "de_AT") == "de-AT")
        #expect(spoken(.de, ["en-US"], "en_CH") == "de-DE")
        #expect(spoken(.en, ["de-CH"], "de_CH") == "en-US")
    }

    @Test("Engines without a model for a region fall back to the language's main one")
    func standardLocale() {
        #expect(languageTag(VoiceLocale.standard(for: Locale(identifier: "de-LI"))) == "de-DE")
        #expect(languageTag(VoiceLocale.standard(for: Locale(identifier: "en-IN"))) == "en-US")
        #expect(languageTag(VoiceLocale.standard(for: AppLocale.de)) == "de-DE")
    }

    @Test("Language names are in the app language")
    func languageNames() {
        #expect(VoiceLocale.languageName(of: Locale(identifier: "de-CH"), in: .en) == "German")
        #expect(VoiceLocale.languageName(of: Locale(identifier: "en-US"), in: .de) == "Englisch")
    }

    @Test("Only a failure of the engine itself tries the next one")
    func fallbackRule() {
        #expect(VoiceInputError.failed("x").triesNextEngine)
        #expect(VoiceInputError.unsupportedLanguage.triesNextEngine)
        #expect(!VoiceInputError.modelUnavailable.triesNextEngine)
        #expect(!VoiceInputError.microphoneDenied.triesNextEngine)
        #expect(!VoiceInputError.speechRecognitionDenied.triesNextEngine)
        #expect(!VoiceInputError.audioUnavailable.triesNextEngine)
        #expect(VoiceInputError(VoiceInputError.modelUnavailable) == .modelUnavailable)
    }
}
