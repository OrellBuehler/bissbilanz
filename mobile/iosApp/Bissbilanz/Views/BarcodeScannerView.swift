import AVFoundation
import SwiftUI
import VisionKit

struct BarcodeScannerView: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(FoodLabeler.self) private var foodLabeler
    @Environment(FoodImageLoader.self) private var foodImageLoader
    @Environment(\.dismiss) private var dismiss

    @State private var scannedBarcode: String?
    @State private var isSearching = false
    @State private var notFound = false
    @State private var lookupFailed = false
    @State private var cameraPermission: AVAuthorizationStatus = .notDetermined
    @State private var isTorchOn = false
    /// The flow after a scan lives in this stack's path: one sheet, pushed
    /// steps. Back returns to the previous step; closing the sheet at any
    /// depth discards the whole flow.
    @State private var path: [ScanStep] = []

    private enum ScanStep: Hashable {
        case create(barcode: String?)
        case log(Food)
    }

    /// VisionKit's DataScanner is used on supported hardware; the AVFoundation
    /// preview is the fallback (notably the Simulator, where isSupported is
    /// false). Evaluated once — device capability does not change at runtime.
    private let useDataScanner = DataScannerViewController.isSupported

    var body: some View {
        NavigationStack(path: $path) {
            scannerRoot
                .navigationDestination(for: ScanStep.self) { step in
                    switch step {
                    case let .create(barcode):
                        // Replace, don't append, once the food is saved: the
                        // form is spent and the food exists now, so Back from
                        // the log step must land on the camera, not on a form
                        // that would create a duplicate.
                        FoodEditForm(barcode: barcode) { created in
                            path = [.log(created)]
                        }
                    case let .log(food):
                        // Scanning a barcode is a logging shortcut, so a hit
                        // goes straight to the log step instead of parking on
                        // the food's detail page and making logging a second
                        // tap. After a successful log the whole flow collapses
                        // — dismiss() captures the sheet root's dismiss, so it
                        // tears down the entire presentation regardless of
                        // depth. Back returns to the camera for the next item.
                        LogFoodForm(
                            food: food,
                            date: DateFormatting.today,
                            showsDetailsLink: true,
                            onFoodRemoved: { path = [] },
                            onLogged: { dismiss() }
                        )
                    }
                }
        }
        .onChange(of: path.isEmpty) { _, atScanner in
            if atScanner {
                resetScanner()
            } else {
                // A pushed step covers the camera, which stops the session and
                // takes the lamp out with it; the icon has to agree on the way
                // back.
                isTorchOn = false
            }
        }
    }

    /// The camera, dark whatever the appearance, below a Ledger header (title,
    /// torch, Close) — below and not behind it, so VisionKit's guidance text
    /// does not run under the title; lookups report in a panel at the bottom. The navigation bar stays hidden here and comes back on the
    /// pushed steps.
    private var scannerRoot: some View {
        ZStack {
            if cameraPermission == .authorized {
                if useDataScanner {
                    DataScannerView(
                        onBarcodeScanned: handleBarcode,
                        isActive: path.isEmpty,
                        isTorchOn: $isTorchOn
                    )
                    .ignoresSafeArea(edges: [.horizontal, .bottom])
                } else {
                    CameraPreviewView(onBarcodeScanned: handleBarcode, isTorchOn: isTorchOn)
                        .ignoresSafeArea(edges: [.horizontal, .bottom])

                    ScannerViewfinder()
                }
            } else if cameraPermission == .denied || cameraPermission == .restricted {
                ScannerPermissionDenied()
            } else {
                Ledger.ground.ignoresSafeArea()
            }

            VStack {
                Spacer()
                scannerStatus
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.bottom, 24)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            ScannerHeader(
                showsTorch: cameraPermission == .authorized && ScannerTorch.isAvailable,
                isTorchOn: $isTorchOn,
                onClose: { dismiss() }
            )
        }
        .background(Ledger.ground.ignoresSafeArea())
        .ledgerCameraAppearance()
        .navigationTitle(L10n.scanBarcode)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .navigationBar)
        .task {
            #if DEBUG
            if let barcode = UITestLaunch.scannedBarcode {
                handleBarcode(barcode)
                return
            }
            #endif
            cameraPermission = AVCaptureDevice.authorizationStatus(for: .video)
            if cameraPermission == .notDetermined {
                let granted = await AVCaptureDevice.requestAccess(for: .video)
                cameraPermission = granted ? .authorized : .denied
            }
        }
    }

    @ViewBuilder
    private var scannerStatus: some View {
        if isSearching {
            HStack(spacing: 12) {
                ProgressView()
                Text(L10n.lookingUp)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
            }
            .ledgerCameraPanel()
        } else if lookupFailed {
            ScannerResultPanel(
                title: L10n.barcodeLookupFailed,
                message: L10n.barcodeLookupFailedHint,
                secondaryTitle: L10n.scanAgain,
                secondaryImage: nil,
                onSecondary: { resetScanner() },
                primaryTitle: L10n.retry,
                primaryImage: nil,
                onPrimary: {
                    if let scannedBarcode {
                        lookUp(scannedBarcode)
                    }
                }
            )
        } else if notFound {
            ScannerResultPanel(
                title: L10n.notFound,
                message: nil,
                secondaryTitle: L10n.retry,
                secondaryImage: "arrow.counterclockwise",
                onSecondary: { resetScanner() },
                primaryTitle: L10n.createFoodForBarcode,
                primaryImage: "plus",
                onPrimary: {
                    notFound = false
                    path.append(.create(barcode: scannedBarcode))
                }
            )
        }
    }

    private func handleBarcode(_ barcode: String) {
        // The camera stays in the view tree while a step is pushed — the
        // path.isEmpty guard keeps stray detections from firing behind it.
        guard scannedBarcode == nil, path.isEmpty else { return }
        scannedBarcode = barcode

        UINotificationFeedbackGenerator().notificationOccurred(.success)

        lookUp(barcode)
    }

    private func lookUp(_ barcode: String) {
        guard !isSearching else { return }
        isSearching = true
        notFound = false
        lookupFailed = false

        Task {
            do {
                switch try await foodRepository.resolveScannedBarcode(barcode) {
                case let .existing(food):
                    path.append(.log(food))
                case let .imported(created):
                    // No-ops unless the OFF import left it with no labels.
                    FoodAutoLabeler.labelIfNeeded(
                        created,
                        labeler: foodLabeler,
                        foodRepository: foodRepository,
                        foodImageLoader: foodImageLoader
                    )
                    path.append(.log(created))
                case .notFound:
                    notFound = true
                    UINotificationFeedbackGenerator().notificationOccurred(.warning)
                }
            } catch {
                reportLookupFailure(error)
                lookupFailed = true
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            }
            isSearching = false
        }
    }

    private func reportLookupFailure(_ error: Error) {
        let reason = OpenFoodFactsLookupFailure.reason(for: error)
        if OpenFoodFactsLookupFailure.isExpected(reason: reason) {
            ErrorReporter.addBreadcrumb(
                "barcode lookup failed, not reported",
                category: "barcode",
                level: .warning,
                data: ["reason": reason]
            )
        } else {
            ErrorReporter.captureWarning("Barcode lookup failed", context: ["reason": reason])
        }
    }

    private func resetScanner() {
        scannedBarcode = nil
        notFound = false
        lookupFailed = false
    }
}

// MARK: - Camera screen pieces

// Shared by the scanner and `BarcodeCaptureView`; both draw them under
// `ledgerCameraAppearance()`, so the tokens resolve to their dark values over
// the picture.

/// The header of a camera screen on the dark ground: the title, the torch
/// when the device has one, and Close.
struct ScannerHeader: View {
    let showsTorch: Bool
    @Binding var isTorchOn: Bool
    let onClose: () -> Void
    var title: String = L10n.scanBarcode

    var body: some View {
        LedgerScreenHeader(title: title) {
            if showsTorch {
                LedgerIconButton(
                    systemImage: isTorchOn ? "flashlight.on.fill" : "flashlight.off.fill",
                    accessibilityLabel: isTorchOn ? L10n.torchOff : L10n.torchOn
                ) {
                    isTorchOn.toggle()
                }
            }
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerQuiet)
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .padding(.top, 12)
        .padding(.bottom, 10)
        .background(Ledger.ground.opacity(0.9).ignoresSafeArea(edges: .top))
    }
}

/// The frame drawn over the AVFoundation preview, where VisionKit's own
/// guidance is not available.
struct ScannerViewfinder: View {
    var body: some View {
        RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
            .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            .frame(width: 280, height: 160)
            .accessibilityHidden(true)
    }
}

/// No camera access: what is missing, and the way to Settings.
struct ScannerPermissionDenied: View {
    @ScaledMetric(relativeTo: .largeTitle) private var glyph: CGFloat = 40

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Image(systemName: "camera")
                .font(.system(size: glyph, weight: .light))
                .foregroundStyle(Ledger.ink)
                .accessibilityHidden(true)
            LedgerEmptyState(title: L10n.cameraRequired, message: L10n.enableCameraHint) {
                Button(L10n.openSettings) {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .buttonStyle(.ledgerPrimary)
            }
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

/// A lookup result over the camera: what happened, then an outlined and a
/// solid button of equal height.
struct ScannerResultPanel: View {
    let title: String
    let message: String?
    let secondaryTitle: String
    let secondaryImage: String?
    let onSecondary: () -> Void
    let primaryTitle: String
    let primaryImage: String?
    let onPrimary: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .ledgerType(.bodyStrong)
                    .foregroundStyle(Ledger.ink)
                if let message {
                    Text(message)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            HStack(spacing: 10) {
                Button(action: onSecondary) {
                    ScannerButtonLabel(title: secondaryTitle, systemImage: secondaryImage)
                }
                .buttonStyle(.ledgerSecondaryWide)
                Button(action: onPrimary) {
                    ScannerButtonLabel(title: primaryTitle, systemImage: primaryImage)
                }
                .buttonStyle(.ledgerPrimaryWide)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerCameraPanel()
        .accessibilityElement(children: .contain)
    }
}

/// A panel button's label, as tall as its neighbour.
private struct ScannerButtonLabel: View {
    let title: String
    let systemImage: String?

    var body: some View {
        Group {
            if let systemImage {
                Label(title, systemImage: systemImage)
            } else {
                Text(title)
            }
        }
        .frame(maxHeight: .infinity)
    }
}

// MARK: - Camera Preview

struct CameraPreviewView: UIViewRepresentable {
    let onBarcodeScanned: (String) -> Void
    var isTorchOn = false

    func makeUIView(context: Context) -> UIView {
        let view = UIView(frame: .zero)
        view.backgroundColor = .black
        let coordinator = context.coordinator

        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let input = try? AVCaptureDeviceInput(device: device)
        else {
            return view
        }

        let session = AVCaptureSession()
        session.addInput(input)

        let output = AVCaptureMetadataOutput()
        session.addOutput(output)

        output.setMetadataObjectsDelegate(coordinator, queue: .main)
        output.metadataObjectTypes = [.ean8, .ean13, .upce, .code128, .code39]

        let previewLayer = AVCaptureVideoPreviewLayer(session: session)
        previewLayer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(previewLayer)

        coordinator.session = session
        coordinator.device = device
        coordinator.previewLayer = previewLayer

        DispatchQueue.global(qos: .userInitiated).async {
            session.startRunning()
        }

        return view
    }

    func updateUIView(_ uiView: UIView, context: Context) {
        // Update preview layer frame to match actual view bounds
        context.coordinator.previewLayer?.frame = uiView.bounds

        ScannerTorch.set(isTorchOn, on: context.coordinator.device)
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onBarcodeScanned: onBarcodeScanned)
    }

    class Coordinator: NSObject, AVCaptureMetadataOutputObjectsDelegate {
        let onBarcodeScanned: (String) -> Void
        var session: AVCaptureSession?
        var device: AVCaptureDevice?
        var previewLayer: AVCaptureVideoPreviewLayer?

        init(onBarcodeScanned: @escaping (String) -> Void) {
            self.onBarcodeScanned = onBarcodeScanned
        }

        func metadataOutput(
            _: AVCaptureMetadataOutput,
            didOutput metadataObjects: [AVMetadataObject],
            from _: AVCaptureConnection
        ) {
            guard let object = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
                  let barcode = object.stringValue
            else { return }
            onBarcodeScanned(barcode)
        }
    }

    static func dismantleUIView(_: UIView, coordinator: Coordinator) {
        // The lamp goes out here on the main thread — one device lock, and
        // `AVCaptureDevice` isn't Sendable (see `ScannerTorch.device`).
        ScannerTorch.set(false, on: coordinator.device)
        // `stopRunning` does not: Apple documents it as a blocking call that
        // should not run on the main queue, and it routinely takes hundreds of
        // milliseconds — a hitch on every dismissal of the scanner sheet. The
        // session is retained by the closure until it has actually stopped.
        let session = coordinator.session
        DispatchQueue.global(qos: .userInitiated).async {
            session?.stopRunning()
        }
    }
}

// MARK: - Torch

/// The lamp belongs to the capture device, not to the session, which is how a
/// torch button can exist at all on the VisionKit path — DataScannerViewController
/// exposes no torch control, but the device underneath it does.
///
/// Reaching for a device a running session owns has to be done sparingly. Every
/// `lockForConfiguration` contends with the focus and exposure adjustments the
/// session is making continuously, so the scanner views re-apply their wanted
/// state on each update and this decides when that actually costs anything.
enum ScannerTorch {
    /// The default video device, when it has a lamp. Resolved once:
    /// `AVCaptureDevice.default(for:)` is not cheap, the SwiftUI views asking
    /// for it are re-created constantly, and the hardware does not change while
    /// the app runs.
    ///
    /// `nonisolated(unsafe)` because `AVCaptureDevice` is not `Sendable`; the
    /// handle is written once and every caller is on the main actor anyway.
    nonisolated(unsafe) static let device: AVCaptureDevice? =
        AVCaptureDevice.default(for: .video).flatMap { $0.hasTorch ? $0 : nil }

    static var isAvailable: Bool { device != nil }

    /// Full power is the first thing the system throttles when the lamp heats
    /// up, and it is far more than a barcode at arm's length needs. Backing off
    /// keeps the capture pipeline out of thermal pressure, which is what stalls
    /// the preview.
    private static let level: Float = 0.6

    @discardableResult
    static func set(_ isOn: Bool) -> Bool {
        set(isOn, on: device)
    }

    /// Returns whether the lamp is lit afterwards — not always what was asked
    /// for, since a device can refuse. Takes the device explicitly for the
    /// AVFoundation fallback, which opens its own.
    @discardableResult
    static func set(_ isOn: Bool, on device: AVCaptureDevice?) -> Bool {
        guard let device, device.hasTorch else { return false }
        // Callers re-apply on every view update; a lamp already in the wanted
        // state is left alone rather than re-locking the running device. Read
        // through `isTorchActive`, not `torchMode`: the mode survives a session
        // restart that put the lamp out, so only the former notices that the
        // state needs applying again.
        guard isOn != device.isTorchActive else { return isOn }
        guard (try? device.lockForConfiguration()) != nil else { return false }
        defer { device.unlockForConfiguration() }

        guard isOn else {
            device.torchMode = .off
            return false
        }
        // The lamp reports itself unavailable while it cools down, and setting
        // the mode regardless raises rather than lights anything.
        guard device.isTorchAvailable, device.isTorchModeSupported(.on) else { return false }
        return (try? device.setTorchModeOn(level: level)) != nil
    }
}
