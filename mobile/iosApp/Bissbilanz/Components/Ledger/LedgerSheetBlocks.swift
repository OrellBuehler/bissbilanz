import SwiftUI

// Pieces of the log and edit sheets: the headline a log form opens with, the
// top line of a detail sheet, the camera surfaces, a status line, the remove
// badge on a photo and the check box.

// MARK: - Headline

/// The head of a log or entry form: eyebrow and title with the photo beside
/// them, the calorie figure in accent with an optional caption, and the
/// protein / carbs / fat / fiber columns. Without totals only the title shows.
struct LedgerFigureHeadline: View {
    let eyebrow: String?
    let title: String
    var imageUrl: String?
    let totals: DashboardTotals?
    var caption: String?

    @ScaledMetric(relativeTo: .title) private var imageSize: CGFloat = 56

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    if let eyebrow, !eyebrow.isEmpty {
                        Text(eyebrow)
                            .ledgerType(.eyebrow)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(2)
                    }
                    LedgerTitle(title)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let imageUrl, !imageUrl.isEmpty {
                    FoodImageView(imageUrl: imageUrl)
                        .frame(width: imageSize, height: imageSize)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .accessibilityHidden(true)
                }
            }
            if let totals {
                VStack(alignment: .leading, spacing: 16) {
                    LedgerHeroNumber(
                        value: MacroFormat.kcal(totals.calories),
                        unit: "kcal",
                        type: .figure,
                        leadingCaption: caption
                    )
                    LedgerMacroColumns(columns: columns(totals), spacing: 2)
                }
            }
        }
    }

    private func columns(_ totals: DashboardTotals) -> [LedgerMacroColumn] {
        [
            column("protein", L10n.protein, totals.protein),
            column("carbs", L10n.carbs, totals.carbs),
            column("fat", L10n.fat, totals.fat),
            column("fiber", L10n.fiber, totals.fiber),
        ]
    }

    private func column(_ id: String, _ name: String, _ grams: Double) -> LedgerMacroColumn {
        LedgerMacroColumn(id: id, label: name, value: MacroFormat.nutrient(grams), suffix: " g")
    }
}

// MARK: - Sheet top bar

/// The top line of a sheet whose title sits in its headline (food detail, the
/// log form): Close on the left, the sheet's own actions on the right.
struct LedgerSheetTopBar<Actions: View>: View {
    let onClose: () -> Void
    let actions: Actions

    init(onClose: @escaping () -> Void, @ViewBuilder actions: () -> Actions) {
        self.onClose = onClose
        self.actions = actions()
    }

    var body: some View {
        HStack(spacing: 4) {
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerQuiet)
            Spacer(minLength: 8)
            actions
        }
    }
}

extension LedgerSheetTopBar where Actions == EmptyView {
    init(onClose: @escaping () -> Void) {
        self.init(onClose: onClose) { EmptyView() }
    }
}

// MARK: - Camera surfaces

extension View {
    /// Camera and photo screens are dark whatever the appearance setting: the
    /// tokens resolve to their dark values over the picture, and a navigation
    /// bar over the picture gets the dark ground with light text and a light
    /// status bar (an ink title on a transparent bar vanished over the black
    /// picture in light mode). The one answer for every photo surface.
    func ledgerCameraAppearance() -> some View {
        toolbarBackground(Ledger.ground, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .environment(\.colorScheme, .dark)
    }

    /// A Ledger panel over a camera picture: the (dark) ground behind the
    /// content, nearly opaque, radius 12.
    func ledgerCameraPanel() -> some View {
        padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(
                Ledger.ground.opacity(0.9),
                in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
            )
    }
}

// MARK: - Status line

/// A short status in the Ledger type: an optional glyph and text in one
/// colour, no fill. Replaces tinted capsules ("New", "Ready for review").
struct LedgerStatusText: View {
    let text: String
    var systemImage: String?
    var tint: Color = Ledger.secondary

    var body: some View {
        HStack(spacing: 5) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.ledger(.caption, weight: .semibold))
                    .accessibilityHidden(true)
            }
            Text(text)
                .ledgerType(.captionStrong)
                .lineLimit(2)
        }
        .foregroundStyle(tint)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Photo remove badge

/// The remove badge on the corner of an attached photo: an ink disc with an
/// on-ink cross, inside a 44 point target that grows inwards from the corner.
struct LedgerPhotoRemoveButton: View {
    let accessibilityLabel: String
    var accessibilityHint: String?
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var disc: CGFloat = 24

    var body: some View {
        Button(role: .destructive, action: action) {
            Image(systemName: "xmark")
                .font(.system(size: disc * 0.45, weight: .bold))
                .foregroundStyle(Ledger.onInk)
                .frame(width: disc, height: disc)
                .background(Ledger.ink, in: Circle())
                .padding(6)
                .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget, alignment: .topTrailing)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityHint(accessibilityHint ?? "")
    }
}

// MARK: - Check box

/// The Ledger check: a 1.5 secondary outlined square that fills with ink and an
/// on-ink check when on. A graphic only; the row around it is the control.
struct LedgerCheckbox: View {
    let isOn: Bool

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 22

    var body: some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(isOn ? Ledger.ink : Ledger.ground)
            .overlay {
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .strokeBorder(isOn ? Ledger.ink : Ledger.secondary, lineWidth: Ledger.Metric.rule)
            }
            .overlay {
                if isOn {
                    Image(systemName: "checkmark")
                        .font(.system(size: size * 0.55, weight: .bold))
                        .foregroundStyle(Ledger.onInk)
                }
            }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}
