import SwiftUI

/// A last look at a picked photo before it is stored: the whole picture, fitted
/// inside the screen, with the "Remove background" switch. Unlike
/// `ImageCropSheet` there is no crop — a recipe step photo keeps the framing it
/// was taken with.
struct PhotoReviewSheet: View {
    let onCancel: () -> Void
    /// The photo to store, and whether it is a transparent cut-out (PNG)
    /// rather than a plain photo (JPEG).
    let onConfirm: (UIImage, Bool) -> Void

    @State private var removal: BackgroundRemoval

    init(image: UIImage, onCancel: @escaping () -> Void, onConfirm: @escaping (UIImage, Bool) -> Void) {
        _removal = State(initialValue: BackgroundRemoval(original: image))
        self.onCancel = onCancel
        self.onConfirm = onConfirm
    }

    var body: some View {
        NavigationStack {
            ZStack {
                if removal.isShowingCutout {
                    CutoutCheckerboard()
                } else {
                    Ledger.ground
                }
                Image(uiImage: removal.displayed)
                    .resizable()
                    .scaledToFit()
                    .padding(16)
                    .accessibilityHidden(true)
                if removal.isWorking {
                    BackgroundRemovalProgress()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    BackgroundRemovalMessage(removal: removal)
                    BackgroundRemovalToggle(removal: removal)
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 16)
            }
            .background(Ledger.ground.ignoresSafeArea())
            .ledgerCameraAppearance()
            .ledgerCameraNavigationBar()
            .navigationTitle(L10n.reviewPhoto)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.cancel, action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.useThisPhoto) {
                        onConfirm(removal.displayed, removal.isShowingCutout)
                    }
                    .disabled(removal.isWorking)
                }
            }
        }
    }
}
