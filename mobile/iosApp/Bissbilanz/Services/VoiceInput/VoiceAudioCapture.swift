import AVFoundation

/// The microphone for voice input: a record audio session and an engine tap
/// that hands each buffer to a sink on the audio thread. The tap block is made
/// in a nonisolated function: one formed on the main actor would carry its
/// isolation, and Swift 6 traps when the audio thread calls it. `stop()`
/// removes the tap, stops the engine and releases the session, so other
/// audio resumes; the engines call it on every way out.
@MainActor
final class VoiceAudioCapture {
    private let engine = AVAudioEngine()
    private var isTapped = false
    private var isSessionActive = false

    /// Activates the session and returns the microphone's format;
    /// `audioUnavailable` when the session cannot record or the input has no
    /// format (a call holds the microphone).
    func prepare() throws -> AVAudioFormat {
        let session = AVAudioSession.sharedInstance()
        do {
            // `.record` silences other audio by itself; ducking is not an
            // option for it.
            try session.setCategory(.record, mode: .measurement, options: [])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            Self.report("voice input audio session refused", error)
            throw VoiceInputError.audioUnavailable
        }
        isSessionActive = true
        let format = engine.inputNode.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw VoiceInputError.audioUnavailable
        }
        return format
    }

    func start(format: AVAudioFormat, sink: @escaping @Sendable (AVAudioPCMBuffer) -> Void) throws {
        Self.installTap(on: engine.inputNode, format: format, sink: sink)
        isTapped = true
        engine.prepare()
        do {
            try engine.start()
        } catch {
            Self.report("voice input audio engine refused", error)
            throw VoiceInputError.audioUnavailable
        }
    }

    func stop() {
        if isTapped {
            engine.inputNode.removeTap(onBus: 0)
            isTapped = false
        }
        engine.stop()
        guard isSessionActive else { return }
        isSessionActive = false
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            Self.report("voice input audio session not released", error)
        }
    }

    private nonisolated static func installTap(
        on node: AVAudioInputNode,
        format: AVAudioFormat,
        sink: @escaping @Sendable (AVAudioPCMBuffer) -> Void
    ) {
        node.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
            sink(buffer)
        }
    }

    private nonisolated static func report(_ message: String, _ error: any Error) {
        ErrorReporter.addBreadcrumb(message, category: "voice", level: .warning, data: [
            "reason": ErrorReporter.reason(for: error),
        ])
    }
}
