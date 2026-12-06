import AVFoundation
import Foundation
import Speech

/// Voice input through `SFSpeechRecognizer`: what iOS 18 to 25 get, and the
/// fallback when the iOS 26 analyzer fails for a reason of its own. On-device
/// only: a recognizer that would send the audio to Apple's servers counts as
/// unsupported, so no audio ever leaves the phone. It needs the speech
/// recognition permission on top of the microphone.
@MainActor
final class SpeechRecognizerVoiceEngine: VoiceTranscriptionEngine {
    let kind = VoiceEngineKind.recognizer

    private var updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation?
    private var setup: Task<Void, Never>?
    private var capture: VoiceAudioCapture?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?

    func supports(_ locale: Locale) async -> Bool {
        Self.recognizer(for: locale)?.supportsOnDeviceRecognition == true
    }

    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error> {
        tearDown()
        let (stream, updates) = AsyncThrowingStream.makeStream(of: VoiceTranscriptUpdate.self)
        self.updates = updates
        setup = Task { await self.begin(locale: locale, updates: updates) }
        return stream
    }

    func finish() async {
        guard let request else {
            await cancel()
            return
        }
        capture?.stop()
        capture = nil
        // The result handler reports the final result and ends the updates.
        request.endAudio()
    }

    func cancel() async {
        tearDown()
        updates?.finish()
        updates = nil
    }

    private func tearDown() {
        setup?.cancel()
        setup = nil
        capture?.stop()
        capture = nil
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
    }

    private func begin(locale: Locale, updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation) async {
        do {
            guard await Self.authorized() else {
                throw VoiceInputError.speechRecognitionDenied
            }
            try Task.checkCancellation()
            guard let recognizer = Self.recognizer(for: locale), recognizer.supportsOnDeviceRecognition else {
                throw VoiceInputError.unsupportedLanguage
            }
            guard recognizer.isAvailable else {
                throw VoiceInputError.modelUnavailable
            }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            request.requiresOnDeviceRecognition = true
            request.addsPunctuation = true
            request.taskHint = .dictation
            self.recognizer = recognizer
            self.request = request
            let capture = VoiceAudioCapture()
            self.capture = capture
            let microphone = try capture.prepare()
            task = recognizer.recognitionTask(with: request, resultHandler: Self.resultHandler(updates))
            let feed = RecognitionAudioFeed(request)
            try capture.start(format: microphone, sink: { feed.append($0) })
            updates.yield(.listening)
        } catch {
            guard !Task.isCancelled else { return }
            tearDown()
            updates.finish(throwing: VoiceInputError(error))
        }
    }

    /// The recognizer for `locale`, else for its language's main region.
    nonisolated static func recognizer(for locale: Locale) -> SFSpeechRecognizer? {
        SFSpeechRecognizer(locale: locale) ?? SFSpeechRecognizer(locale: VoiceLocale.standard(for: locale))
    }

    nonisolated static func authorized() async -> Bool {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized:
            return true
        case .notDetermined:
            let status = await withCheckedContinuation {
                (continuation: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
            }
            return status == .authorized
        case .denied, .restricted:
            return false
        @unknown default:
            return false
        }
    }

    /// Made outside the main actor: the recognizer calls it on its own queue.
    nonisolated static func resultHandler(
        _ updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation
    ) -> @Sendable (SFSpeechRecognitionResult?, (any Error)?) -> Void {
        let segments = RecognizerSegmentsBox()
        return { result, error in
            if let result {
                let text = result.bestTranscription.formattedString
                let endsSegment = result.speechRecognitionMetadata != nil
                for update in segments.update(text: text, endsSegment: endsSegment || result.isFinal) {
                    updates.yield(update)
                }
                if result.isFinal {
                    updates.finish()
                    return
                }
            }
            guard let error else { return }
            if SpeechRecognizerVoiceEngine.isNoSpeech(error) {
                updates.finish()
            } else {
                updates.finish(throwing: VoiceInputError(error))
            }
        }
    }

    /// "No speech detected": the recognizer gave up on silence, which ends the
    /// text rather than failing.
    nonisolated static func isNoSpeech(_ error: any Error) -> Bool {
        let error = error as NSError
        return error.domain == "kAFAssistantErrorDomain" && error.code == 1110
    }
}

/// Maps the recognizer's results onto finalized and volatile text. On-device
/// recognition since iOS 17 can start a new segment after a pause (metadata on
/// a result marks the end of one) whose results no longer repeat the earlier
/// text; a recognizer that does repeat it has that prefix taken off.
struct RecognizerSegments {
    private var committedText = ""

    mutating func update(text: String, endsSegment: Bool) -> [VoiceTranscriptUpdate] {
        let fresh = !committedText.isEmpty && text.hasPrefix(committedText)
            ? String(text.dropFirst(committedText.count))
            : text
        guard endsSegment else { return [.volatile(fresh)] }
        committedText = text
        if fresh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return [.volatile("")]
        }
        return [.final(fresh)]
    }
}

/// `RecognizerSegments` for the result handler, which the recognizer calls on
/// its own serial queue, one result at a time.
private final class RecognizerSegmentsBox: @unchecked Sendable {
    private var segments = RecognizerSegments()

    func update(text: String, endsSegment: Bool) -> [VoiceTranscriptUpdate] {
        segments.update(text: text, endsSegment: endsSegment)
    }
}

/// Hands microphone buffers to the recognition request. Only the audio tap
/// calls `append`, one buffer at a time.
private final class RecognitionAudioFeed: @unchecked Sendable {
    private let request: SFSpeechAudioBufferRecognitionRequest

    init(_ request: SFSpeechAudioBufferRecognitionRequest) {
        self.request = request
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        request.append(buffer)
    }
}
