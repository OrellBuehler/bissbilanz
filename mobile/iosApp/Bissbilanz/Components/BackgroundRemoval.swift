import SwiftUI

/// The "Remove background" state shared by the square cropper and the step
/// photo review sheet: the original photo, the cut-out once it exists, and
/// whether the cut-out is the one being shown.
///
/// The cut-out is computed on first use and kept, so flipping the switch back
/// and forth costs nothing after the first time.
@MainActor
@Observable
final class BackgroundRemoval {
    let original: UIImage
    private(set) var cutout: UIImage?
    private(set) var isShowingCutout = false
    private(set) var isWorking = false
    private(set) var message: String?

    init(original: UIImage) {
        self.original = original
    }

    var displayed: UIImage {
        isShowingCutout ? (cutout ?? original) : original
    }

    func setShowingCutout(_ show: Bool) async {
        message = nil
        guard show else {
            isShowingCutout = false
            return
        }
        if cutout != nil {
            isShowingCutout = true
            return
        }
        guard !isWorking else { return }
        isWorking = true
        defer { isWorking = false }
        do {
            guard let result = try await cutOutSubject(original) else {
                message = L10n.noSubjectFound
                return
            }
            cutout = result
            isShowingCutout = true
        } catch {
            ErrorReporter.captureWarning(
                "Subject cutout failed", context: ["reason": ErrorReporter.reason(for: error)]
            )
            message = L10n.removeBackgroundFailed
        }
    }
}

/// The switch itself, on a Ledger camera panel so it reads over a photo.
/// Drawn inside a dark-forced screen (`ledgerCameraAppearance`).
struct BackgroundRemovalToggle: View {
    let removal: BackgroundRemoval

    var body: some View {
        Toggle(isOn: Binding(
            get: { removal.isWorking || removal.isShowingCutout },
            set: { show in Task { await removal.setShowingCutout(show) } }
        )) {
            Label(L10n.removeBackground, systemImage: "wand.and.stars")
                .ledgerType(.labelMedium)
                .foregroundStyle(Ledger.ink)
        }
        .fixedSize()
        .disabled(removal.isWorking)
        .ledgerCameraPanel()
    }
}

/// The spinner over the photo while the cut-out is computed.
struct BackgroundRemovalProgress: View {
    var body: some View {
        ProgressView()
            .controlSize(.large)
            .padding(20)
            .background(
                Ledger.ground.opacity(0.9),
                in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
            )
    }
}

/// The "No subject found" / failure line under the switch.
struct BackgroundRemovalMessage: View {
    let removal: BackgroundRemoval

    var body: some View {
        if let message = removal.message {
            Text(message)
                .ledgerType(.label)
                .foregroundStyle(Ledger.ink)
                .ledgerCameraPanel()
                .allowsHitTesting(false)
        }
    }
}

/// A neutral checkerboard, the usual way to show that an image is transparent.
/// The raised and hairline tokens, which the dark-forced photo screens resolve
/// to dark greys under their light controls.
struct CutoutCheckerboard: View {
    private let cell: CGFloat = 12

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Ledger.raised))
            let columns = Int((size.width / cell).rounded(.up))
            let rows = Int((size.height / cell).rounded(.up))
            var light = Path()
            for row in 0 ..< rows {
                for column in 0 ..< columns where (row + column).isMultiple(of: 2) {
                    light.addRect(CGRect(
                        x: CGFloat(column) * cell, y: CGFloat(row) * cell, width: cell, height: cell
                    ))
                }
            }
            context.fill(light, with: .color(Ledger.hairline))
        }
        .accessibilityHidden(true)
    }
}
