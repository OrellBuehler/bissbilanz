import AVFoundation
import Combine
import SwiftUI
import Vision
import VisionKit

/// VisionKit barcode scanner: Apple's standard scanning UX with live
/// highlighting, guidance, multi-item tap-to-select and pinch-to-zoom.
///
/// `BarcodeScannerView` uses this when `DataScannerViewController.isSupported`
/// is true (real A12+ hardware) and falls back to the AVFoundation
/// `CameraPreviewView` otherwise (notably the Simulator, where `isSupported`
/// is false). Both paths call the same `handleBarcode`, so the Open Food Facts
/// → prefill flow is identical.
struct DataScannerView: View {
    let onBarcodeScanned: (String) -> Void
    /// Whether scanning should be running. The owner passes false while a
    /// navigation step covers the camera: VisionKit may stop scanning on its
    /// own when the view is obscured, and the isScanning latch would suppress
    /// the restart — stopping and starting explicitly makes it deterministic.
    var isActive = true
    /// Whether the lamp should be lit. A binding, because the scanner puts it
    /// out itself when the lamp refuses or the camera session dies.
    @Binding var isTorchOn: Bool

    /// Bumped when the camera session reports a runtime error, which makes the
    /// representable stop and start scanning again.
    @State private var restarts = 0

    private static let maxRestarts = 3

    var body: some View {
        DataScannerRepresentable(
            onBarcodeScanned: onBarcodeScanned,
            isActive: isActive,
            isTorchOn: $isTorchOn,
            restarts: restarts
        )
        .onReceive(
            NotificationCenter.default
                .publisher(for: AVCaptureSession.runtimeErrorNotification)
                .receive(on: DispatchQueue.main)
        ) { notification in
            // A dead session leaves the preview on its last frame with the
            // main thread running, so nothing else would report it.
            let error = notification.userInfo?[AVCaptureSessionErrorKey] as? NSError
            ErrorReporter.captureWarning("Barcode scanner camera stopped", context: [
                "domain": error?.domain ?? "unknown",
                "code": error?.code ?? 0,
                "torch": isTorchOn,
                "restarts": restarts,
            ])
            isTorchOn = false
            if restarts < Self.maxRestarts {
                restarts += 1
            }
        }
        .onReceive(
            NotificationCenter.default
                .publisher(for: AVCaptureSession.wasInterruptedNotification)
                .receive(on: DispatchQueue.main)
        ) { notification in
            ErrorReporter.addBreadcrumb(
                "scanner camera interrupted",
                category: "barcode",
                level: .warning,
                data: [
                    "reason": notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int ?? 0,
                    "torch": isTorchOn,
                ]
            )
        }
    }
}

private struct DataScannerRepresentable: UIViewControllerRepresentable {
    let onBarcodeScanned: (String) -> Void
    let isActive: Bool
    /// The torch is applied here rather than by the owner because it only
    /// burns for a device a *running* session holds.
    @Binding var isTorchOn: Bool
    let restarts: Int

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let controller = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.ean8, .ean13, .upce, .code128, .code39, .qr])],
            qualityLevel: .balanced,
            recognizesMultipleItems: true,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: true,
            isHighlightingEnabled: true
        )
        controller.delegate = context.coordinator
        context.coordinator.restarts = restarts
        return controller
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {
        let coordinator = context.coordinator
        guard isActive else {
            Self.stop(controller, coordinator)
            return
        }
        if coordinator.restarts != restarts {
            coordinator.restarts = restarts
            Self.stop(controller, coordinator)
        }
        // startScanning() throws until the controller's view joins the
        // hierarchy; retry on each update and latch once it takes. (The class
        // is not open, so this can't be done by overriding viewDidAppear.)
        if !coordinator.isScanning {
            guard (try? controller.startScanning()) != nil else { return }
            coordinator.isScanning = true
        }
        guard coordinator.appliedTorch != isTorchOn else { return }
        let wasLit = coordinator.appliedTorch == true
        // The lamp has to be set on the camera VisionKit's session is running.
        // On phones with several back cameras that is a virtual multi-camera
        // device, not the default wide-angle one, and configuring the wide
        // camera underneath it freezes the preview on its last frame.
        let sessionDevice = controller.captureDevice
        let device = sessionDevice ?? ScannerTorch.device
        let lit = ScannerTorch.set(isTorchOn, on: device)
        coordinator.appliedTorch = isTorchOn
        coordinator.torchDevice = device
        guard isTorchOn || wasLit else { return }
        ErrorReporter.addBreadcrumb(
            "scanner torch",
            category: "barcode",
            data: [
                "on": isTorchOn,
                "lit": lit,
                "device": device?.deviceType.rawValue ?? "none",
                "from_session": sessionDevice != nil,
            ]
        )
        if isTorchOn, !lit {
            // The lamp refused (cooling down, or no torch on this camera): the
            // icon has to agree.
            let torch = $isTorchOn
            Task { @MainActor in
                torch.wrappedValue = false
            }
        }
    }

    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        stop(controller, coordinator)
    }

    /// Off before stop: the lamp only answers while the session still holds
    /// the device.
    @MainActor
    private static func stop(_ controller: DataScannerViewController, _ coordinator: Coordinator) {
        ScannerTorch.set(false, on: coordinator.torchDevice ?? ScannerTorch.device)
        controller.stopScanning()
        coordinator.isScanning = false
        coordinator.appliedTorch = nil
        coordinator.torchDevice = nil
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onBarcodeScanned: onBarcodeScanned)
    }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let onBarcodeScanned: (String) -> Void
        var isScanning = false
        /// What the lamp was last told, so a torch already in the wanted state
        /// is not re-set on every layout pass. Cleared when scanning stops: the
        /// session takes the lamp with it, so it has to be applied again on the
        /// next start.
        var appliedTorch: Bool?
        /// The camera the lamp was last set on, so it is put out on the same
        /// one.
        var torchDevice: AVCaptureDevice?
        var restarts = 0

        init(onBarcodeScanned: @escaping (String) -> Void) {
            self.onBarcodeScanned = onBarcodeScanned
        }

        func dataScanner(_: DataScannerViewController, didTapOn item: RecognizedItem) {
            forward(item)
        }

        func dataScanner(
            _: DataScannerViewController,
            didAdd addedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            // Auto-select only when a single barcode is in frame; with several,
            // wait for the user to tap the intended one.
            guard allItems.count == 1, let item = addedItems.first else { return }
            forward(item)
        }

        func dataScanner(
            _: DataScannerViewController,
            becameUnavailableWithError _: DataScannerViewController.ScanningUnavailable
        ) {
            // No recovery needed: BarcodeScannerView renders this path only on
            // supported hardware, and transient unavailability resolves when the
            // view reappears (scanning restarts in viewDidAppear).
        }

        /// Forwarding is deduped downstream by `BarcodeScannerView`'s
        /// `scannedBarcode` gate, mirroring the AVFoundation coordinator.
        private func forward(_ item: RecognizedItem) {
            guard case let .barcode(barcode) = item, let payload = barcode.payloadStringValue else { return }
            onBarcodeScanned(payload)
        }
    }
}

private extension DataScannerViewController {
    /// The camera VisionKit's capture session is using, read from the preview
    /// layer in its view tree. Nil until the session exists, or if VisionKit
    /// stops drawing the preview with an `AVCaptureVideoPreviewLayer`.
    var captureDevice: AVCaptureDevice? {
        guard isViewLoaded, let session = view.layer.capturePreviewLayer?.session else { return nil }
        return session.inputs
            .compactMap { ($0 as? AVCaptureDeviceInput)?.device }
            .first { $0.hasMediaType(.video) }
    }
}

private extension CALayer {
    var capturePreviewLayer: AVCaptureVideoPreviewLayer? {
        if let preview = self as? AVCaptureVideoPreviewLayer {
            return preview
        }
        for layer in sublayers ?? [] {
            if let preview = layer.capturePreviewLayer {
                return preview
            }
        }
        return nil
    }
}
