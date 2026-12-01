import PhotosUI
import SwiftUI

/// Captures or picks a photo of a nutrition-facts panel, runs on-device OCR,
/// and hands the parsed values back for confirmation in `FoodEditForm`.
/// Always pushed into the enclosing stack — the system back button covers
/// cancellation, and `dismiss()` pops back to the form once values parse.
///
/// A library photo needs no camera permission (`PhotosPicker` is out of
/// process); the camera path reuses the existing `NSCameraUsageDescription`.
struct NutritionLabelScanView: View {
    @Environment(\.dismiss) private var dismiss
    let onParsed: (ParsedNutrition) -> Void

    @State private var photoItem: PhotosPickerItem?
    @State private var showCamera = false
    @State private var isProcessing = false
    @State private var errorMessage: String?

    private let scanner = NutritionLabelScanner()

    @ScaledMetric(relativeTo: .largeTitle) private var glyph: CGFloat = 40

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Image(systemName: "doc.text.viewfinder")
                    .font(.system(size: glyph, weight: .light))
                    .foregroundStyle(Ledger.ink)
                    .accessibilityHidden(true)
                    .padding(.top, 12)

                VStack(alignment: .leading, spacing: 8) {
                    LedgerTitle(L10n.scanLabel)
                    Text(L10n.scanLabelHint)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if isProcessing {
                    HStack(spacing: 12) {
                        ProgressView()
                        Text(L10n.scanningLabel)
                            .ledgerType(.bodyDense)
                            .foregroundStyle(Ledger.secondary)
                    }
                    .frame(minHeight: Ledger.Metric.largeControlHeight)
                } else {
                    VStack(spacing: 10) {
                        if UIImagePickerController.isSourceTypeAvailable(.camera) {
                            Button {
                                showCamera = true
                            } label: {
                                Label(L10n.takePhoto, systemImage: "camera")
                            }
                            .buttonStyle(.ledgerPrimaryWide)
                        }

                        PhotosPicker(selection: $photoItem, matching: .images) {
                            Label(L10n.choosePhoto, systemImage: "photo.on.rectangle")
                        }
                        .buttonStyle(.ledgerSecondaryWide)
                    }
                    .controlSize(.large)
                }

                if let errorMessage {
                    LedgerFormNote(errorMessage, tint: Ledger.destructive, systemImage: "exclamationmark.circle")
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        // The title is in the content, under the glyph.
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .fullScreenCover(isPresented: $showCamera) {
            Group {
                CameraPicker(
                    onImage: { image in
                        showCamera = false
                        process(image)
                    },
                    onCancel: { showCamera = false }
                )
                .ignoresSafeArea()
            }
            .ledgerSheet()
        }
        .onChange(of: photoItem) { _, item in
            guard let item else { return }
            loadPhoto(item)
        }
    }

    private func loadPhoto(_ item: PhotosPickerItem) {
        isProcessing = true
        errorMessage = nil
        Task {
            guard let data = try? await item.loadTransferable(type: Data.self),
                  let image = UIImage(data: data)
            else {
                fail(L10n.scanLabelFailed)
                return
            }
            process(image)
        }
    }

    private func process(_ image: UIImage) {
        isProcessing = true
        errorMessage = nil
        guard let data = image.uprightImageData() else {
            fail(L10n.scanLabelFailed)
            return
        }
        Task {
            do {
                let parsed = try await scanner.scan(data)
                if parsed.isEmpty {
                    fail(L10n.scanLabelNoData)
                } else {
                    onParsed(parsed)
                    dismiss()
                }
            } catch {
                ErrorReporter.captureWarning("Nutrition label scan failed", context: ["reason": ErrorReporter.reason(for: error)])
                fail(L10n.scanLabelFailed)
            }
        }
    }

    private func fail(_ message: String) {
        errorMessage = message
        isProcessing = false
        photoItem = nil
    }
}

private extension UIImage {
    /// Re-encodes the image with an upright (.up) orientation so Vision reads
    /// text the right way up regardless of how the photo was taken.
    func uprightImageData() -> Data? {
        if imageOrientation == .up {
            return jpegData(compressionQuality: 0.9)
        }
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = scale
        let upright = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: size))
        }
        return upright.jpegData(compressionQuality: 0.9)
    }
}
