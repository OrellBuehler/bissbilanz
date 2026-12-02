import AVFoundation
import SwiftUI
import VisionKit

/// Scan-only counterpart of `BarcodeScannerView`: hands the first detected
/// code to `onScanned` and dismisses, with no lookup or logging. The food
/// form uses it to fill its barcode field. The same dark camera screen with
/// the Ledger header.
struct BarcodeCaptureView: View {
    let onScanned: (String) -> Void

    @Environment(\.dismiss) private var dismiss

    @State private var cameraPermission: AVAuthorizationStatus = .notDetermined
    @State private var isTorchOn = false
    @State private var delivered = false

    private let useDataScanner = DataScannerViewController.isSupported

    var body: some View {
        NavigationStack {
            ZStack {
                if cameraPermission == .authorized {
                    if useDataScanner {
                        DataScannerView(onBarcodeScanned: handleBarcode, isTorchOn: $isTorchOn)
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
                cameraPermission = AVCaptureDevice.authorizationStatus(for: .video)
                if cameraPermission == .notDetermined {
                    let granted = await AVCaptureDevice.requestAccess(for: .video)
                    cameraPermission = granted ? .authorized : .denied
                }
            }
        }
    }

    private func handleBarcode(_ barcode: String) {
        guard !delivered else { return }
        delivered = true
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        onScanned(barcode)
        dismiss()
    }
}
