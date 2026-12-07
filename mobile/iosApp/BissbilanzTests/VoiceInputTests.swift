import AVFoundation
@testable import Bissbilanz
import Foundation
import Testing
import UIKit

private typealias UpdateContinuation = AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation

/// A scripted engine with the contract of the real ones: one transcription at
/// a time, `finish` and `cancel` act on the current one, and work that ends
/// late holds the updates of its own transcription. The test yields the
/// updates and decides what finishing does.
@MainActor
private final class FakeVoiceEngine: VoiceTranscriptionEngine {
    let kind: VoiceEngineKind
    var supported: Bool
    /// What `authorize()` answers, after `authorizeDelay` (a permission alert).
    var refusal: VoiceInputError?
    var authorizeDelay: Duration?
    /// What `finish()` does with the current stream; ends it when nil.
    var onFinish: ((UpdateContinuation) -> Void)?
    /// `finish()` leaves the stream to `completeLateFinishes()`, like a
    /// finalization that takes its time.
    var finishesLate = false
    private(set) var continuation: UpdateContinuation?
    private(set) var lateFinishes: [UpdateContinuation] = []
    private(set) var locales: [Locale] = []
    private(set) var authorizeCount = 0
    private(set) var finishCount = 0
    private(set) var cancelCount = 0

    init(_ kind: VoiceEngineKind, supported: Bool = true) {
        self.kind = kind
        self.supported = supported
    }

    func supports(_: Locale) async -> Bool {
        supported
    }

    func authorize() async -> VoiceInputError? {
        authorizeCount += 1
        if let authorizeDelay {
            try? await Task.sleep(for: authorizeDelay)
        }
        return refusal
    }

    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error> {
        continuation?.finish()
        locales.append(locale)
        let (stream, continuation) = AsyncThrowingStream.makeStream(of: VoiceTranscriptUpdate.self)
        self.continuation = continuation
        return stream
    }

    func finish() {
        finishCount += 1
        guard let continuation else { return }
        if finishesLate {
            lateFinishes.append(continuation)
        } else if let onFinish {
            onFinish(continuation)
        } else {
            continuation.finish()
        }
    }

    func cancel() {
        cancelCount += 1
        continuation?.finish()
        continuation = nil
    }

    func send(_ updates: VoiceTranscriptUpdate...) {
        for update in updates {
            continuation?.yield(update)
        }
    }

    func fail(_ error: VoiceInputError) {
        continuation?.finish(throwing: error)
    }

    /// The finalizations `finish()` left running end now, each on its own
    /// transcription, as an analysis cancelled under it ends.
    func completeLateFinishes() {
        for pending in lateFinishes {
            pending.yield(.final("late"))
            pending.finish(throwing: CancellationError())
        }
        lateFinishes = []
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

    @Test(
        "An OS with the analyzer gets it first and the recognizer as the fallback",
        .enabled(if: VoiceEngines.analyzerAvailable, "The analyzer needs iOS 26")
    )
    func standardEnginesOnThisOS() {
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

    @Test("A refused speech recognition permission is explained, not listened past")
    func speechRecognitionRefused() async throws {
        let recognizer = FakeVoiceEngine(.recognizer)
        recognizer.refusal = .speechRecognitionRestricted
        let voice = controller([recognizer])
        voice.start { _ in }
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.speechRecognitionRestricted))
        #expect(recognizer.locales.isEmpty)
    }

    @Test("The setup watchdog does not run while a permission alert is up")
    func permissionAlertIsNotTimed() async throws {
        let recognizer = FakeVoiceEngine(.recognizer)
        recognizer.authorizeDelay = .milliseconds(400)
        var timing = Self.patient
        timing.startTimeout = .milliseconds(150)
        let voice = controller([recognizer], timing: timing)
        _ = try await startListening(voice, recognizer)
        #expect(recognizer.authorizeCount == 1)
        #expect(recognizer.locales.count == 1)
        voice.cancel()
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

    @Test("Cancelling a download stops the engine at once")
    func cancelDownload() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        voice.start { _ in }
        try await waitUntil { engine.continuation != nil }
        engine.send(.downloading(0.1))
        try await waitUntil { voice.phase == .downloading(0.1) }
        voice.stop()
        #expect(voice.phase == .idle)
        #expect(engine.cancelCount == 1)
    }

    @Test("A model that cannot be downloaded now is explained, not retried with the recognizer")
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
        #expect(analyzer.cancelCount >= 1)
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
        #expect(recognizer.authorizeCount == 1)
        #expect(voice.engineKind == .recognizer)
        recognizer.send(.listening, .final("Toast."))
        try await waitUntil { voice.transcript.finalized == "Toast." }
        voice.stop()
        try await waitUntil { !delivered.texts.isEmpty }
        #expect(delivered.texts == ["Toast."])
        #expect(voice.phase == .idle)
        #expect(recognizer.cancelCount == 1)
    }

    @Test("A fallback after listening leaves no interruption observer behind")
    func fallbackDropsInterruptionObserver() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        _ = try await startListening(voice, analyzer)
        analyzer.fail(.failed("insufficient resources"))
        try await waitUntil { recognizer.continuation != nil }
        #expect(voice.phase == .preparing)
        NotificationCenter.default.post(
            name: AVAudioSession.interruptionNotification,
            object: nil,
            userInfo: [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.began.rawValue]
        )
        try await Task.sleep(for: .milliseconds(50))
        #expect(voice.phase == .preparing)
        #expect(recognizer.cancelCount == 0)
        voice.cancel()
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

    @Test("After Done, a failure ends voice input instead of starting the next engine")
    func noFallbackAfterDone() async throws {
        let analyzer = FakeVoiceEngine(.analyzer)
        analyzer.onFinish = { $0.finish(throwing: VoiceInputError.failed("finalize failed")) }
        let recognizer = FakeVoiceEngine(.recognizer)
        let voice = controller([analyzer, recognizer])
        _ = try await startListening(voice, analyzer)
        voice.stop()
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.failed("finalize failed")))
        #expect(recognizer.authorizeCount == 0)
        #expect(recognizer.locales.isEmpty)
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
        // Released after the text is handed over: the microphone is off.
        #expect(engine.cancelCount == 1)
    }

    @Test("Done with nothing heard says so and releases the engine")
    func nothingHeard() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)
        voice.stop()
        try await waitUntil { !voice.phase.isActive }
        #expect(voice.phase == .failed(.nothingHeard))
        #expect(delivered.texts.isEmpty)
        #expect(engine.cancelCount == 1)
        voice.dismissFailure()
        #expect(voice.phase == .idle)
    }

    @Test("Cancel mid-utterance drops the text, including results already on their way")
    func cancelMidUtterance() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        let voice = controller([engine])
        let delivered = try await startListening(voice, engine)
        engine.send(.volatile("two eg"))
        try await waitUntil { voice.transcript.volatile == "two eg" }

        // Queued before the cancel in the same turn: the stream still hands
        // it to the cancelled loop, which must drop it.
        engine.send(.final("Two eggs."))
        voice.cancel()
        #expect(voice.phase == .idle)
        #expect(voice.transcript.isEmpty)
        #expect(engine.cancelCount == 1)
        try await Task.sleep(for: .milliseconds(50))
        #expect(voice.transcript.isEmpty)
        #expect(delivered.texts.isEmpty)
        #expect(voice.phase == .idle)

        let again = Delivered()
        voice.start { again.texts.append($0) }
        try await waitUntil { engine.locales.count == 2 }
        #expect(voice.phase.isActive)
        voice.cancel()
    }

    @Test("Work of an earlier transcription that ends late never reaches a newer one")
    func lateFinishOfEarlierRun() async throws {
        let engine = FakeVoiceEngine(.analyzer)
        engine.finishesLate = true
        var timing = Self.patient
        timing.finishTimeout = .milliseconds(50)
        let voice = controller([engine], timing: timing)
        let first = try await startListening(voice, engine)
        engine.send(.final("Two eggs"))
        try await waitUntil { voice.transcript.finalized == "Two eggs" }
        voice.stop()
        try await waitUntil { !first.texts.isEmpty }
        #expect(first.texts == ["Two eggs"])
        #expect(engine.lateFinishes.count == 1)

        engine.finishesLate = false
        let second = try await startListening(voice, engine)
        engine.completeLateFinishes()
        try await Task.sleep(for: .milliseconds(50))
        #expect(voice.phase == .listening)
        #expect(voice.transcript.isEmpty)

        engine.send(.final("Toast"))
        try await waitUntil { voice.transcript.finalized == "Toast" }
        voice.stop()
        try await waitUntil { !second.texts.isEmpty }
        #expect(second.texts == ["Toast"])
        #expect(first.texts == ["Two eggs"])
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
        #expect(engine.cancelCount >= 1)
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
        #expect(segments.update(text: "Two eggs and toast", endsSegment: false) == [.volatile("and toast")])
        #expect(segments.update(text: "Two eggs and toast.", endsSegment: true) == [.final("and toast.")])
    }

    @Test("A last result with every segment adds nothing twice")
    func recognizerWholeTranscriptAtEnd() {
        var segments = RecognizerSegments()
        #expect(segments.update(text: "Two eggs.", endsSegment: true) == [.final("Two eggs.")])
        #expect(segments.update(text: "And toast.", endsSegment: true) == [.final("And toast.")])
        #expect(segments.update(text: "Two eggs. And toast.", endsSegment: true) == [.volatile("")])
    }

    @Test("A result that revises the finalized words' punctuation keeps only the new words")
    func recognizerRevisesPrefix() {
        var segments = RecognizerSegments()
        #expect(segments.update(text: "Two eggs.", endsSegment: true) == [.final("Two eggs.")])
        #expect(segments.update(text: "two eggs and toast", endsSegment: false) == [.volatile("and toast")])
        #expect(segments.update(text: "Two eggs, and toast.", endsSegment: true) == [.final("and toast.")])
    }

    @Test("The recognizer has to speak the wanted language on the device")
    func recognizerChoice() {
        struct Candidate {
            let name: String
            let language: String
            let onDevice: Bool
        }
        func choose(_ candidates: [Candidate], _ language: String) -> String? {
            SpeechRecognizerVoiceEngine.choose(
                candidates,
                language: language,
                languageOf: { $0.language },
                onDevice: { $0.onDevice }
            )?.name
        }
        // English in Switzerland with a German keyboard: the recognizer asked
        // for en-CH comes back German.
        #expect(choose([
            Candidate(name: "en-CH", language: "de", onDevice: true),
            Candidate(name: "en-US", language: "en", onDevice: true),
        ], "en") == "en-US")
        // A regional recognizer without on-device recognition: the main region.
        #expect(choose([
            Candidate(name: "de-CH", language: "de", onDevice: false),
            Candidate(name: "de-DE", language: "de", onDevice: true),
        ], "de") == "de-DE")
        #expect(choose([
            Candidate(name: "de-CH", language: "de", onDevice: true),
            Candidate(name: "de-DE", language: "de", onDevice: true),
        ], "de") == "de-CH")
        #expect(choose([Candidate(name: "en-US", language: "en", onDevice: false)], "en") == nil)
        #expect(choose([Candidate(name: "de-DE", language: "de", onDevice: true)], "en") == nil)
    }

    @Test("Recognizers are tried in the user's region, then the language's main one")
    func recognizerLocales() {
        #expect(VoiceLocale.candidates(for: Locale(identifier: "de-CH")).map { languageTag($0) } == ["de-CH", "de-DE"])
        #expect(VoiceLocale.candidates(for: Locale(identifier: "en-CH")).map { languageTag($0) } == ["en-CH", "en-US"])
        #expect(VoiceLocale.candidates(for: VoiceLocale.standard(for: AppLocale.de)).map { languageTag($0) } == ["de-DE"])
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
        #expect(!VoiceInputError.speechRecognitionRestricted.triesNextEngine)
        #expect(!VoiceInputError.audioUnavailable.triesNextEngine)
        #expect(VoiceInputError(VoiceInputError.modelUnavailable) == .modelUnavailable)
    }

    @Test("Results that end with a cancellation the engine did not ask for are a failure")
    func streamEnding() {
        #expect(VoiceInputError.ending(CancellationError(), cancelledByEngine: true) == nil)
        #expect(VoiceInputError.ending(VoiceInputError.failed("x"), cancelledByEngine: true) == nil)
        let unasked = VoiceInputError.ending(CancellationError(), cancelledByEngine: false)
        #expect(unasked == .failed("results ended early"))
        #expect(unasked?.triesNextEngine == true)
        #expect(VoiceInputError.ending(VoiceInputError.modelUnavailable, cancelledByEngine: false) == .modelUnavailable)
    }
}
