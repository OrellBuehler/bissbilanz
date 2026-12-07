import AVFoundation
import Foundation
import Speech

/// Voice input through `SFSpeechRecognizer`: what iOS 18 to 25 get, and the
/// fallback when the iOS 26 analyzer fails for a reason of its own. On-device
/// only: a recognizer that would send the audio to Apple's servers counts as
/// unsupported, so no audio ever leaves the phone. It needs the speech
/// recognition permission on top of the microphone. Setup has no waits, so a
/// transcription starts within `transcribe` and `cancel()` ends it at once.
@MainActor
final class SpeechRecognizerVoiceEngine: VoiceTranscriptionEngine {
    let kind = VoiceEngineKind.recognizer

    private var updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation?
    private var capture: VoiceAudioCapture?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?

    /// Before the permission is answered the on-device flag is not relied on
    /// (it may not be known yet); `transcribe` checks it again and explains.
    func supports(_ locale: Locale) async -> Bool {
        if Self.recognizer(for: locale) != nil {
            return true
        }
        return SFSpeechRecognizer.authorizationStatus() == .notDetermined
            && Self.recognizer(for: locale, requiringOnDevice: false) != nil
    }

    func authorize() async -> VoiceInputError? {
        let status = await Self.authorization()
        switch status {
        case .authorized:
            return nil
        case .restricted:
            return .speechRecognitionRestricted
        case .denied, .notDetermined:
            return .speechRecognitionDenied
        @unknown default:
            return .speechRecognitionDenied
        }
    }

    func transcribe(locale: Locale) -> AsyncThrowingStream<VoiceTranscriptUpdate, Error> {
        cancel()
        let (stream, updates) = AsyncThrowingStream.makeStream(of: VoiceTranscriptUpdate.self)
        self.updates = updates
        begin(locale: locale, updates: updates)
        return stream
    }

    func finish() {
        guard let request, updates != nil else {
            return cancel()
        }
        capture?.stop()
        capture = nil
        // The result handler reports the final result and ends the updates.
        request.endAudio()
    }

    func cancel() {
        let pending = updates
        updates = nil
        capture?.stop()
        capture = nil
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
        pending?.finish()
    }

    private func begin(locale: Locale, updates: AsyncThrowingStream<VoiceTranscriptUpdate, Error>.Continuation) {
        do {
            guard let recognizer = Self.recognizer(for: locale) else {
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
            updates.finish(throwing: VoiceInputError(error))
            cancel()
        }
    }

    /// The on-device recognizer for `locale`'s language: `locale` itself, else
    /// its language's main region. `SFSpeechRecognizer(locale:)` can hand back
    /// a recognizer for another language (the keyboard's dictation language),
    /// so the language is checked, not just that one came back.
    nonisolated static func recognizer(for locale: Locale, requiringOnDevice: Bool = true) -> SFSpeechRecognizer? {
        choose(
            VoiceLocale.candidates(for: locale).compactMap { SFSpeechRecognizer(locale: $0) },
            language: locale.language.languageCode?.identifier,
            languageOf: { $0.locale.language.languageCode?.identifier },
            onDevice: { !requiringOnDevice || $0.supportsOnDeviceRecognition }
        )
    }

    /// The first candidate in `language` that recognizes on the device.
    nonisolated static func choose<Candidate>(
        _ candidates: [Candidate],
        language: String?,
        languageOf: (Candidate) -> String?,
        onDevice: (Candidate) -> Bool
    ) -> Candidate? {
        guard let language else { return nil }
        return candidates.first { languageOf($0) == language && onDevice($0) }
    }

    nonisolated static func authorization() async -> SFSpeechRecognizerAuthorizationStatus {
        let status = SFSpeechRecognizer.authorizationStatus()
        guard status == .notDetermined else { return status }
        return await withCheckedContinuation {
            (continuation: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
    }

    /// Made outside the main actor: the recognizer calls it on its `queue`
    /// (the main operation queue unless set otherwise), one result at a time.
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
/// text, while other results repeat everything heard so far, revised or not.
/// Words already finalized are taken off the front, compared without case
/// and punctuation: everything finalized so far, else the last segment.
struct RecognizerSegments {
    private var committedWords: [String] = []
    private var segmentWords: [String] = []

    mutating func update(text: String, endsSegment: Bool) -> [VoiceTranscriptUpdate] {
        let fresh = Self.fresh(text, after: [committedWords, segmentWords])
        guard endsSegment else { return [.volatile(fresh)] }
        segmentWords = Self.words(text)
        committedWords += Self.words(fresh)
        if fresh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return [.volatile("")]
        }
        return [.final(fresh)]
    }

    private static func fresh(_ text: String, after prefixes: [[String]]) -> String {
        let words = text.split(whereSeparator: \.isWhitespace)
        let normalized = words.map { normalize($0) }
        for prefix in prefixes where !prefix.isEmpty && normalized.starts(with: prefix) {
            return words.dropFirst(prefix.count).joined(separator: " ")
        }
        return text
    }

    private static func words(_ text: String) -> [String] {
        text.split(whereSeparator: \.isWhitespace).map { normalize($0) }
    }

    private static func normalize(_ word: Substring) -> String {
        word.lowercased().trimmingCharacters(in: .punctuationCharacters)
    }
}

/// `RecognizerSegments` for the result handler, which the recognizer calls
/// one result at a time.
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
