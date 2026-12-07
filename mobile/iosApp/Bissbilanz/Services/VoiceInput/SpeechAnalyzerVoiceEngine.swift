#if compiler(>=6.2)
import AVFoundation
import Foundation
import Speech

/// Voice input on iOS 26 and later: `SpeechAnalyzer` with the
/// `SpeechTranscriber` model where the device has it, else
/// `DictationTranscriber` (the system dictation model, older devices). Both
/// run on the device, so no audio leaves it, and neither needs the speech
/// recognition permission, only the microphone. A missing model is installed
/// through `AssetInventory` with its progress shown; when only the lesser model
/// is installed it runs now and the better one downloads in the background for
/// next time. Double-gated like every iOS 26 API here: `#if compiler(>=6.2)`
/// and `@available`.
///
/// Every transcription gets a token (`run`, bumped by `cancel()`); the setup
/// and `finish()` tasks check it after each wait, and each holds the updates
/// of its own transcription, so a task of an earlier one never touches a newer
/// one.
@available(iOS 26.0, *)
@MainActor
final class SpeechAnalyzerVoiceEngine: VoiceTranscriptionEngine {
    let kind = VoiceEngineKind.analyzer

    /// A download without progress for this long counts as failed (offline,
    /// or the system deferred it), shorter than the controller's start timeout
    /// so the user learns why.
    static let downloadStall: Duration = .seconds(15)

    private var run = 0
    private var updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation?
    private var setup: Task<Void, Never>?
    private var results: Task<Void, Never>?
    private var finalizing: Task<Void, Never>?
    private var capture: VoiceAudioCapture?
    private var inputs: AsyncStream<AnalyzerInput>.Continuation?
    private var analyzer: SpeechAnalyzer?

    func supports(_ locale: Locale) async -> Bool {
        if SpeechTranscriber.isAvailable, await SpeechTranscriber.supportedLocale(equivalentTo: locale) != nil {
            return true
        }
        return await DictationTranscriber.supportedLocale(equivalentTo: locale) != nil
    }

    func authorize() async -> VoiceInputError? {
        nil
    }

    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error> {
        cancel()
        let token = run
        let (stream, updates) = AsyncThrowingStream.makeStream(of: VoiceTranscriptUpdate.self)
        self.updates = updates
        setup = Task { await self.begin(locale: locale, updates: updates, token: token) }
        return stream
    }

    func finish() {
        guard let analyzer, let pending = updates else {
            return cancel()
        }
        let token = run
        capture?.stop()
        capture = nil
        inputs?.finish()
        inputs = nil
        // The results stream ends once this returns, and `results` then ends
        // the updates after the last final result.
        finalizing = Task {
            do {
                try await analyzer.finalizeAndFinishThroughEndOfInput()
                if token == self.run {
                    self.analyzer = nil
                }
            } catch {
                let cancelled = Task.isCancelled || token != self.run
                if let failure = VoiceInputError.ending(error, cancelledByEngine: cancelled) {
                    pending.finish(throwing: failure)
                } else {
                    pending.finish()
                }
            }
        }
    }

    func cancel() {
        run += 1
        let pending = updates
        let running = analyzer
        updates = nil
        analyzer = nil
        setup?.cancel()
        setup = nil
        results?.cancel()
        results = nil
        finalizing?.cancel()
        finalizing = nil
        capture?.stop()
        capture = nil
        inputs?.finish()
        inputs = nil
        pending?.finish()
        if let running {
            Task { await running.cancelAndFinishNow() }
        }
    }

    /// Resources go into the properties as soon as they exist, so a `cancel()`
    /// while this waits stops them; after each wait a stale token stops it.
    private func begin(
        locale: Locale,
        updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation,
        token: Int
    ) async {
        do {
            let module = try await Self.readyModule(for: locale, updates: updates)
            try ensureCurrent(token)
            guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module.speechModule]) else {
                throw VoiceInputError.failed("no audio format for the model")
            }
            try ensureCurrent(token)
            let capture = VoiceAudioCapture()
            self.capture = capture
            let microphone = try capture.prepare()
            let (sequence, inputs) = AsyncStream.makeStream(of: AnalyzerInput.self)
            self.inputs = inputs
            guard let feed = AnalyzerAudioFeed(from: microphone, to: format, inputs: inputs, updates: updates) else {
                throw VoiceInputError.failed("no audio converter")
            }
            let analyzer = SpeechAnalyzer(modules: [module.speechModule])
            self.analyzer = analyzer
            results = module.forward(to: updates)
            try await analyzer.start(inputSequence: sequence)
            try ensureCurrent(token)
            try capture.start(format: microphone, sink: { feed.append($0) })
            updates.yield(.listening)
        } catch {
            guard token == run, !Task.isCancelled else { return }
            updates.finish(throwing: VoiceInputError(error))
            cancel()
        }
    }

    private func ensureCurrent(_ token: Int) throws {
        try Task.checkCancellation()
        guard token == run else {
            throw CancellationError()
        }
    }

    // MARK: - Models

    /// The installed model to use, installing the preferred one first when
    /// none is.
    private static func readyModule(
        for locale: Locale,
        updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    ) async throws -> AnalyzerModule {
        let candidates = await modules(for: locale)
        guard let preferred = candidates.first else {
            throw VoiceInputError.unsupportedLanguage
        }
        for candidate in candidates {
            guard case .installed = await AssetInventory.status(forModules: [candidate.speechModule]) else { continue }
            if candidate.name != preferred.name {
                installInBackground(preferred)
            }
            return candidate
        }
        try await install(preferred, keeping: locale, updates: updates)
        return preferred
    }

    /// Best first: `SpeechTranscriber` where the device can run it, then
    /// `DictationTranscriber`, each in the supported locale nearest `locale`.
    private static func modules(for locale: Locale) async -> [AnalyzerModule] {
        var modules: [AnalyzerModule] = []
        if SpeechTranscriber.isAvailable, let match = await SpeechTranscriber.supportedLocale(equivalentTo: locale) {
            modules.append(.transcriber(SpeechTranscriber(
                locale: match,
                transcriptionOptions: [],
                reportingOptions: [.volatileResults],
                attributeOptions: []
            )))
        }
        if let match = await DictationTranscriber.supportedLocale(equivalentTo: locale) {
            modules.append(.dictation(DictationTranscriber(locale: match, preset: .progressiveShortDictation)))
        }
        return modules
    }

    /// A refused request (no locale reservation left, an unsupported asset)
    /// is the analyzer's own failure, so the recognizer gets a turn; only a
    /// download that cannot happen now explains itself.
    private static func install(
        _ module: AnalyzerModule,
        keeping locale: Locale,
        updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    ) async throws {
        await makeRoom(for: locale)
        let request: AssetInstallationRequest?
        do {
            request = try await AssetInventory.assetInstallationRequest(supporting: [module.speechModule])
        } catch {
            let reason = ErrorReporter.reason(for: error)
            report("speech model request refused", module: module.name, reason: reason)
            throw VoiceInputError.failed("speech model request refused: \(reason)")
        }
        guard let request else { return }
        updates.yield(.downloading(request.progress.fractionCompleted))
        try await download(request, module: module.name, updates: updates)
        guard case .installed = await AssetInventory.status(forModules: [module.speechModule]) else {
            throw VoiceInputError.modelUnavailable
        }
    }

    /// An app may only reserve so many model locales. At the limit, the
    /// reservation for the other app language is released (the system removes
    /// that model later unless another app uses it).
    private static func makeRoom(for locale: Locale) async {
        let reserved = await AssetInventory.reservedLocales
        let language = locale.language.languageCode
        guard reserved.count >= AssetInventory.maximumReservedLocales,
              !reserved.contains(where: { $0.language.languageCode == language })
        else { return }
        for other in reserved {
            await AssetInventory.release(reservedLocale: other)
        }
    }

    /// Waits for the download while reporting its progress, without ever
    /// waiting on `downloadAndInstall()` itself: it ends on completion, on a
    /// failure, after `downloadStall` without progress, or when the setup is
    /// cancelled. The system keeps downloading in the background after a stall
    /// or a cancel.
    private static func download(
        _ request: AssetInstallationRequest,
        module: String,
        updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    ) async throws {
        let (events, sink) = AsyncStream.makeStream(of: ModelDownloadEvent.self)
        Task {
            do {
                try await request.downloadAndInstall()
                sink.yield(.finished)
            } catch {
                sink.yield(.failed(ErrorReporter.reason(for: error)))
            }
        }
        let ticker = Task {
            while !Task.isCancelled {
                // Only cancellation ends the sleep early, and ends the loop.
                try? await Task.sleep(for: .milliseconds(500))
                sink.yield(.tick)
            }
        }
        defer {
            ticker.cancel()
            sink.finish()
        }
        var fraction = request.progress.fractionCompleted
        var changedAt = ContinuousClock.now
        for await event in events {
            switch event {
            case .finished:
                return
            case let .failed(reason):
                report("speech model download failed", module: module, reason: reason)
                throw VoiceInputError.modelUnavailable
            case .tick:
                let done = request.progress.fractionCompleted
                if done != fraction {
                    fraction = done
                    changedAt = .now
                    updates.yield(.downloading(done))
                } else if ContinuousClock.now - changedAt > downloadStall {
                    report("speech model download stalled", module: module, reason: "\(done)")
                    throw VoiceInputError.modelUnavailable
                }
            }
        }
        try Task.checkCancellation()
    }

    private static func installInBackground(_ module: AnalyzerModule) {
        let speechModule = module.speechModule
        let name = module.name
        Task {
            do {
                guard let request = try await AssetInventory.assetInstallationRequest(supporting: [speechModule]) else {
                    return
                }
                try await request.downloadAndInstall()
            } catch {
                report("speech model background download failed", module: name, reason: ErrorReporter.reason(for: error))
            }
        }
    }

    private nonisolated static func report(_ message: String, module: String, reason: String) {
        ErrorReporter.addBreadcrumb(message, category: "voice", level: .warning, data: [
            "module": module,
            "reason": reason,
        ])
    }
}

private enum ModelDownloadEvent: Sendable {
    case finished
    case failed(String)
    case tick
}

@available(iOS 26.0, *)
private enum AnalyzerModule {
    case transcriber(SpeechTranscriber)
    case dictation(DictationTranscriber)

    var speechModule: any SpeechModule {
        switch self {
        case let .transcriber(module): module
        case let .dictation(module): module
        }
    }

    var name: String {
        switch self {
        case .transcriber: "transcriber"
        case .dictation: "dictation"
        }
    }

    /// Relays the module's results: a volatile result replaces the tentative
    /// text, a final one is appended. Ends the updates when the results end.
    func forward(to updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation) -> Task<Void, Never> {
        switch self {
        case let .transcriber(module):
            return Task {
                do {
                    for try await result in module.results {
                        updates.yield(Self.update(String(result.text.characters), isFinal: result.isFinal))
                    }
                    updates.finish()
                } catch {
                    Self.end(updates, error)
                }
            }
        case let .dictation(module):
            return Task {
                do {
                    for try await result in module.results {
                        updates.yield(Self.update(String(result.text.characters), isFinal: result.isFinal))
                    }
                    updates.finish()
                } catch {
                    Self.end(updates, error)
                }
            }
        }
    }

    static func update(_ text: String, isFinal: Bool) -> VoiceTranscriptUpdate {
        isFinal ? .final(text) : .volatile(text)
    }

    /// The end of the text only when the engine cancelled this forwarding
    /// itself; a `CancellationError` from a failing analysis is a failure.
    static func end(_ updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation, _ error: any Error) {
        if let failure = VoiceInputError.ending(error, cancelledByEngine: Task.isCancelled) {
            updates.finish(throwing: failure)
        } else {
            updates.finish()
        }
    }
}

/// Converts microphone buffers to the analyzer's format and queues them. Only
/// the audio tap calls `append`, one buffer at a time, which is what makes the
/// unchecked `Sendable` sound. A conversion that fails ends the transcription
/// with a failure, so the controller does not wait for its watchdog.
@available(iOS 26.0, *)
private final class AnalyzerAudioFeed: @unchecked Sendable {
    private let converter: AVAudioConverter
    private let format: AVAudioFormat
    private let inputs: AsyncStream<AnalyzerInput>.Continuation
    private let updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    private var failed = false

    init?(
        from microphone: AVAudioFormat,
        to format: AVAudioFormat,
        inputs: AsyncStream<AnalyzerInput>.Continuation,
        updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    ) {
        guard let converter = AVAudioConverter(from: microphone, to: format) else { return nil }
        // Live audio: no priming frames, as in Apple's sample.
        converter.primeMethod = .none
        self.converter = converter
        self.format = format
        self.inputs = inputs
        self.updates = updates
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        guard !failed else { return }
        let ratio = format.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 16
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return }
        let source = PendingAudioBuffer(buffer)
        var error: NSError?
        let status = converter.convert(to: output, error: &error) { _, inputStatus in
            source.take(inputStatus)
        }
        if status == .error || error != nil {
            failed = true
            ErrorReporter.captureWarning("Voice input audio conversion failed", context: [
                "from": "\(buffer.format)",
                "to": "\(format)",
                "error": error.map { ErrorReporter.reason(for: $0) } ?? "status",
            ])
            inputs.finish()
            updates.finish(throwing: VoiceInputError.failed("audio conversion"))
            return
        }
        guard output.frameLength > 0 else { return }
        inputs.yield(AnalyzerInput(buffer: output))
    }
}

/// The one buffer a conversion consumes; the converter asks for more input
/// until told there is none for now.
private final class PendingAudioBuffer: @unchecked Sendable {
    private var buffer: AVAudioPCMBuffer?

    init(_ buffer: AVAudioPCMBuffer) {
        self.buffer = buffer
    }

    func take(_ status: UnsafeMutablePointer<AVAudioConverterInputStatus>) -> AVAudioBuffer? {
        guard let buffer else {
            status.pointee = .noDataNow
            return nil
        }
        self.buffer = nil
        status.pointee = .haveData
        return buffer
    }
}
#endif
