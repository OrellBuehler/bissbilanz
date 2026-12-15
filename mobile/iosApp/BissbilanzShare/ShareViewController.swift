import ImageIO
import os
import UIKit
import UniformTypeIdentifiers

enum ShareError: Error {
    case noImages
    case unreadable
}

/// `NSItemProvider` is not `Sendable`; each one is only used by one loading
/// call at a time, which is what makes the box sound.
private struct ProviderBox: @unchecked Sendable {
    let provider: NSItemProvider
}

/// The share sheet entry "Bissbilanz": reads the shared photos, downsizes them
/// the way the chat composer does and leaves them in the App Group inbox
/// (`ChatShareInbox`), then opens the app on `bissbilanz://chat?share=<batch>`.
/// Nothing is sent: the app asks which chat they go to and puts them in its composer. No UI beyond a
/// spinner, and no decoding of a full-size image, so it stays far below the
/// extension memory limit.
final class ShareViewController: UIViewController {
    /// Matches `ChatStore.photoMaxDimension` and `ChatLimits.maxPhotosPerMessage`.
    nonisolated private static let maxPixelSize = 1024
    nonisolated private static let maxImages = 5
    nonisolated private static let jpegQuality = 0.8

    nonisolated private static let logger = Logger(subsystem: "com.bissbilanz.ios.share", category: "share")

    private var didStart = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        let spinner = UIActivityIndicatorView(style: .large)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.startAnimating()
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !didStart else { return }
        didStart = true
        Task {
            await share()
        }
    }

    private func imageProviders() -> [ProviderBox] {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let providers = items
            .flatMap { $0.attachments ?? [] }
            .filter { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
        return providers.prefix(Self.maxImages).map { ProviderBox(provider: $0) }
    }

    private func share() async {
        let boxes = imageProviders()
        guard !boxes.isEmpty else {
            extensionContext?.cancelRequest(withError: ShareError.noImages)
            return
        }
        var images: [Data] = []
        var lastError: Error = ShareError.noImages
        for box in boxes {
            do {
                let data = try await Self.jpegData(from: box)
                images.append(data)
            } catch {
                lastError = error
                Self.logger.error("Shared image could not be read: \(error.localizedDescription, privacy: .public)")
            }
        }
        guard !images.isEmpty else {
            extensionContext?.cancelRequest(withError: lastError)
            return
        }
        let batch: UUID
        do {
            batch = try ChatShareInbox.standard().write(images)
        } catch {
            Self.logger.error("Shared images could not be stored: \(error.localizedDescription, privacy: .public)")
            extensionContext?.cancelRequest(withError: error)
            return
        }
        if let url = ChatShareInbox.url(for: batch) {
            openHostApp(url)
        }
        extensionContext?.completeRequest(returningItems: nil)
    }

    /// Share extensions have no public open-URL API: the responder chain ends
    /// in the host `UIApplication`, which answers `open(_:options:completionHandler:)`.
    /// Called by selector because the method is marked unavailable to
    /// extensions at compile time. When it does not work the request still
    /// completes and the app finds the batch on its next activation.
    private func openHostApp(_ url: URL) {
        typealias OpenFunction = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        var responder: UIResponder? = self
        while let current = responder {
            if current is UIApplication, current.responds(to: selector) {
                let implementation = current.method(for: selector)
                let open = unsafeBitCast(implementation, to: OpenFunction.self)
                open(current, selector, url as NSURL, NSDictionary(), nil)
                return
            }
            responder = current.next
        }
        Self.logger.error("The host app could not be opened from the share extension")
    }

    nonisolated private static func jpegData(from box: ProviderBox) async throws -> Data {
        do {
            return try await fileThumbnail(from: box)
        } catch {
            Self.logger.info("File representation failed, trying data: \(error.localizedDescription, privacy: .public)")
            return try await dataThumbnail(from: box)
        }
    }

    /// The file `loadFileRepresentation` hands over is deleted when the handler
    /// returns, so the thumbnail is made inside it.
    nonisolated private static func fileThumbnail(from box: ProviderBox) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            _ = box.provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, error in
                guard let url else {
                    continuation.resume(throwing: error ?? ShareError.unreadable)
                    return
                }
                do {
                    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
                        throw ShareError.unreadable
                    }
                    continuation.resume(returning: try Self.thumbnailJPEG(from: source))
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    nonisolated private static func dataThumbnail(from box: ProviderBox) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            _ = box.provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, error in
                guard let data else {
                    continuation.resume(throwing: error ?? ShareError.unreadable)
                    return
                }
                do {
                    guard let source = CGImageSourceCreateWithData(data as CFData, nil) else {
                        throw ShareError.unreadable
                    }
                    continuation.resume(returning: try Self.thumbnailJPEG(from: source))
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    nonisolated private static func thumbnailJPEG(from source: CGImageSource) throws -> Data {
        var thumbnailOptions: [CFString: Any] = [:]
        thumbnailOptions[kCGImageSourceCreateThumbnailFromImageAlways] = true
        thumbnailOptions[kCGImageSourceCreateThumbnailWithTransform] = true
        thumbnailOptions[kCGImageSourceShouldCacheImmediately] = true
        thumbnailOptions[kCGImageSourceThumbnailMaxPixelSize] = maxPixelSize
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
            throw ShareError.unreadable
        }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            output, UTType.jpeg.identifier as CFString, 1, nil
        ) else {
            throw ShareError.unreadable
        }
        var encodeOptions: [CFString: Any] = [:]
        encodeOptions[kCGImageDestinationLossyCompressionQuality] = jpegQuality
        CGImageDestinationAddImage(destination, image, encodeOptions as CFDictionary)
        guard CGImageDestinationFinalize(destination) else {
            throw ShareError.unreadable
        }
        return output as Data
    }
}
