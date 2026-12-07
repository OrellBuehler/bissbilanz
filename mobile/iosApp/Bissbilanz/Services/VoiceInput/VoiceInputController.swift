import AVFoundation
import Foundation
import Observation
import UIKit

enum VoiceInputPhase: Equatable {
    case idle
    case preparing
    case downloading(Double)
    case listening
    case finishing
    case failed(VoiceInputError)

    var isActive: Bool {
        switch self {
        case .preparing, .downloading, .listening, .finishing: true
        case .idle, .failed: false
        }
    }

    var isSettingUp: Bool {
        switch self {
        case .preparing, .downloading: true
        case .idle, .listening, .finishing, .failed: false
        }
    }
}

/// Voice input for one text field. Asks for the microphone, runs the best
/// engine the device has (the next one only when an engine fails for a reason
/// of its own, before anything was heard and before Done), shows the text
/// while it is spoken and hands the final text over when listening ends: Done,
/// a pause after speaking, an interruption or the time limit. Cancel drops it.
/// A watchdog bounds every phase after the permission alerts, so no state
/// waits for good, and every way out cancels the engine, which turns the
/// microphone off.
@MainActor
@Observable
final class VoiceInputController {
    struct Timing {
        /// Setup (the engine starting, a download) without any news from it.
        var startTimeout: Duration
        /// Listening without hearing anything.
        var noSpeechTimeout: Duration
        /// Quiet after the last change to the text: the end of speech.
        var silenceTimeout: Duration
        /// A minute, what `DictationTranscriber`'s short dictation preset and
        /// `SFSpeechRecognizer` are made for.
        var maxDuration: Duration
        /// Waiting for the last final result after the microphone stopped.
        var finishTimeout: Duration

        static let standard = Timing(
            startTimeout: .seconds(30),
            noSpeechTimeout: .seconds(10),
            silenceTimeout: .seconds(4),
            maxDuration: .seconds(60),
            finishTimeout: .seconds(5)
        )
    }

    private(set) var phase: VoiceInputPhase = .idle
    private(set) var transcript = VoiceTranscript()
    /// Whether an engine here can transcribe the app language; the views show
    /// the microphone only then.
    private(set) var isOffered = false
    private(set) var engineKind: VoiceEngineKind?
    private(set) var spokenLocale: Locale?

    private let engines: [any VoiceTranscriptionEngine]
    private let permissions: any VoicePermissions
    private let locale: () -> Locale
    private let timing: Timing
    @ObservationIgnored private var engine: (any VoiceTranscriptionEngine)?
    @ObservationIgnored private var onText: ((String) -> Void)?
    @ObservationIgnored private var session: Task<Void, Never>?
    @ObservationIgnored private var watchdog: Task<Void, Never>?
    @ObservationIgnored private var interruptions: VoiceInterruptionObserver?
    @ObservationIgnored private var listeningSince: ContinuousClock.Instant?
    @ObservationIgnored private var startTimedOut = false
    /// Done (or the end of speech) was asked for: no other engine starts after.
    @ObservationIgnored private var stopRequested = false
    @ObservationIgnored private var generation = 0

    init(
        engines: [any VoiceTranscriptionEngine]? = nil,
        permissions: any VoicePermissions = SystemVoicePermissions(),
        locale: @escaping () -> Locale = { VoiceLocale.spoken() },
        timing: Timing = .standard
    ) {
        self.engines = engines ?? VoiceEngines.standard()
        self.permissions = permissions
        self.locale = locale
        self.timing = timing
    }

    func refreshAvailability() async {
        #if DEBUG
        // Store screenshots show the same controls on every simulator.
        if StoreScreenshotSeed.isRequested {
            isOffered = false
            return
        }
        #endif
        let spoken = locale()
        var offered = false
        for candidate in engines where !offered {
            offered = await candidate.supports(spoken)
        }
        isOffered = offered
    }

    /// Starts listening; `onText` receives what was said once listening ends
    /// with something heard.
    func start(onText: @escaping (String) -> Void) {
        guard !phase.isActive else { return }
        generation += 1
        let current = generation
        transcript = VoiceTranscript()
        engineKind = nil
        stopRequested = false
        self.onText = onText
        phase = .preparing
        session = Task { await self.run(current) }
    }

    /// Done: stops the microphone and hands the text over once the engine has
    /// finalized it. Before listening started there is nothing to keep.
    func stop() {
        switch phase {
        case .listening:
            stopRequested = true
            phase = .finishing
            armWatchdog(generation)
            engine?.finish()
        case .preparing, .downloading:
            cancel()
        case .idle, .finishing, .failed:
            break
        }
    }

    func cancel() {
        guard phase.isActive else { return }
        generation += 1
        session?.cancel()
        reset()
        transcript = VoiceTranscript()
        phase = .idle
    }

    /// A call or Siri, the microphone going away, the media services
    /// restarting or the app leaving the foreground: keep what was heard.
    func interrupt() {
        stop()
    }

    func dismissFailure() {
        if case .failed = phase {
            phase = .idle
        }
    }

    private func run(_ current: Int) async {
        guard await permissions.microphoneGranted() else {
            return end(current, failure: .microphoneDenied)
        }
        guard current == generation else { return }
        let spoken = locale()
        spokenLocale = spoken
        var failure = VoiceInputError.unsupportedLanguage
        for candidate in engines {
            guard await candidate.supports(spoken) else { continue }
            guard current == generation else { return }
            if let refused = await candidate.authorize() {
                return end(current, failure: refused)
            }
            guard current == generation else { return }
            do {
                try await listen(with: candidate, locale: spoken, current)
                return end(current, failure: nil)
            } catch {
                guard current == generation else { return }
                let reason = VoiceInputError(error)
                ErrorReporter.addBreadcrumb("voice input engine failed", category: "voice", level: .warning, data: [
                    "engine": candidate.kind.rawValue,
                    "reason": reason.telemetryReason,
                ])
                releaseEngine()
                guard transcript.isEmpty, reason.triesNextEngine, !stopRequested else {
                    return end(current, failure: reason)
                }
                failure = reason
                phase = .preparing
            }
        }
        end(current, failure: failure)
    }

    private func listen(with candidate: any VoiceTranscriptionEngine, locale spoken: Locale, _ current: Int) async throws {
        engine = candidate
        engineKind = candidate.kind
        startTimedOut = false
        armWatchdog(current)
        for try await update in candidate.transcribe(locale: spoken) {
            guard current == generation else { return }
            apply(update, current)
        }
        if startTimedOut {
            throw VoiceInputError.failed("start timed out")
        }
    }

    private func apply(_ update: VoiceTranscriptUpdate, _ current: Int) {
        switch update {
        case let .downloading(fraction):
            guard phase.isSettingUp else { return }
            phase = .downloading(fraction)
            armWatchdog(current)
        case .listening:
            guard phase.isSettingUp else { return }
            phase = .listening
            listeningSince = .now
            interruptions?.invalidate()
            interruptions = VoiceInterruptionObserver { [weak self] in
                self?.interrupt()
            }
            armWatchdog(current)
            announce(L10n.voiceInputListening(languageName))
        case let .volatile(text):
            guard transcript.volatile != text else { return }
            transcript.show(text)
            if phase == .listening {
                armWatchdog(current)
            }
        case let .final(text):
            transcript.commit(text)
            if phase == .listening {
                armWatchdog(current)
            }
        }
    }

    /// Ends the attempt: hands over what was heard (even when the engine
    /// failed afterwards), or shows why nothing was.
    private func end(_ current: Int, failure: VoiceInputError?) {
        guard current == generation else { return }
        let text = transcript.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let deliver = onText
        if case let .failed(reason) = failure {
            ErrorReporter.captureWarning("Voice input failed", context: [
                "engine": engineKind?.rawValue ?? "none",
                "reason": reason,
                "heard": !text.isEmpty,
            ])
        }
        reset()
        transcript = VoiceTranscript()
        if text.isEmpty {
            let shown = failure ?? .nothingHeard
            phase = .failed(shown)
            announce(L10n.voiceInputError(shown, language: languageName))
        } else {
            phase = .idle
            deliver?(text)
            announce(L10n.voiceInputInserted(text))
        }
    }

    private func reset() {
        releaseEngine()
        onText = nil
        session = nil
    }

    /// Stops the watchdog, the interruption observer and the engine (the
    /// microphone with it).
    private func releaseEngine() {
        watchdog?.cancel()
        watchdog = nil
        interruptions?.invalidate()
        interruptions = nil
        engine?.cancel()
        engine = nil
        listeningSince = nil
    }

    private var languageName: String {
        VoiceLocale.languageName(of: spokenLocale ?? locale())
    }

    /// VoiceOver hears listening start, the text it added and why nothing was.
    private func announce(_ message: String) {
        UIAccessibility.post(notification: .announcement, argument: message)
    }

    private func armWatchdog(_ current: Int) {
        watchdog?.cancel()
        guard let delay = watchdogDelay() else {
            watchdog = nil
            return
        }
        watchdog = Task { [weak self] in
            // Only cancellation ends the sleep early: a re-armed or stopped watchdog.
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.watchdogFired(current)
        }
    }

    private func watchdogDelay() -> Duration? {
        switch phase {
        case .preparing, .downloading:
            return timing.startTimeout
        case .listening:
            let quiet = transcript.isEmpty ? timing.noSpeechTimeout : timing.silenceTimeout
            let elapsed = listeningSince.map { ContinuousClock.now - $0 } ?? .zero
            return max(.zero, min(quiet, timing.maxDuration - elapsed))
        case .finishing:
            return timing.finishTimeout
        case .idle, .failed:
            return nil
        }
    }

    private func watchdogFired(_ current: Int) {
        guard current == generation else { return }
        switch phase {
        case .preparing, .downloading:
            startTimedOut = true
            engine?.cancel()
        case .listening:
            stop()
        case .finishing:
            // No last result in time: keep what was heard so far.
            engine?.cancel()
        case .idle, .failed:
            break
        }
    }
}

/// Ends listening when the audio is taken away. Only registered while the
/// microphone runs, so starting it (which changes the route) does not count.
@MainActor
final class VoiceInterruptionObserver {
    private var tokens: [any NSObjectProtocol] = []

    private static let names: [Notification.Name] = [
        AVAudioSession.interruptionNotification,
        AVAudioSession.routeChangeNotification,
        AVAudioSession.mediaServicesWereResetNotification,
        .AVAudioEngineConfigurationChange,
        UIApplication.didEnterBackgroundNotification,
    ]

    init(onInterruption: @escaping @MainActor @Sendable () -> Void) {
        let center = NotificationCenter.default
        tokens = Self.names.map { name in
            center.addObserver(forName: name, object: nil, queue: .main) { notification in
                guard VoiceInterruptionObserver.endsListening(notification) else { return }
                MainActor.assumeIsolated {
                    onInterruption()
                }
            }
        }
    }

    func invalidate() {
        for token in tokens {
            NotificationCenter.default.removeObserver(token)
        }
        tokens = []
    }

    /// An interruption that begins, the input device going away, or any of the
    /// other notifications (the engine stops itself on a configuration change).
    nonisolated static func endsListening(_ notification: Notification) -> Bool {
        switch notification.name {
        case AVAudioSession.interruptionNotification:
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            return raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:)) == .began
        case AVAudioSession.routeChangeNotification:
            let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            return raw.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:)) == .oldDeviceUnavailable
        default:
            return true
        }
    }
}
