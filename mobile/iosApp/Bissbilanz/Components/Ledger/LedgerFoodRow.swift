import SwiftUI

/// The two-line picker row: name (16) over a mono macro line ("P 34 · C 0 ·
/// F 2", led by the brand when there is one; `meta` replaces the macros and
/// `note`, the user's own words, the whole line), mono calories on the right.
/// `rating` marks the user's stars beside the name. Content only — callers put it in a `Button`
/// or a list row of their own.
struct LedgerFoodRowContent: View {
    let name: String
    var brand: String?
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    var imageUrl: String?
    var isFavorite = false
    var meta: String?
    var rating: Int?
    var note: String?

    @ScaledMetric(relativeTo: .body) private var thumbnail: CGFloat = 36

    var body: some View {
        HStack(spacing: 12) {
            if imageUrl != nil {
                FoodImageView(imageUrl: imageUrl)
                    .frame(width: thumbnail, height: thumbnail)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(name)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if isFavorite {
                        Image(systemName: "heart.fill")
                            .font(.ledger(.caption2))
                            .foregroundStyle(Ledger.tertiary)
                            .accessibilityHidden(true)
                    }
                    if let stars = Rating.stars(rating) {
                        RatingMark(stars: stars)
                    }
                }
                if let note = Rating.note(note) {
                    Text(L10n.ratingNoteQuote(note))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                } else {
                    LedgerMacroLine(brand: brand, protein: protein, carbs: carbs, fat: fat, meta: meta)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(MacroFormat.kcal(calories))
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
    }
}

/// "Alpenhof · P 34 · C 0 · F 2": the brand in the UI face, the macros in mono.
struct LedgerMacroLine: View {
    var brand: String?
    let protein: Double
    let carbs: Double
    let fat: Double
    var meta: String?

    var body: some View {
        HStack(spacing: 0) {
            if let brand, !brand.isEmpty {
                Text(verbatim: "\(brand) \u{00B7} ")
                    .ledgerType(.label)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            if let meta {
                // A caption ("112.5 g · +37.5 g Kohlenhydrate") can outgrow a
                // narrow row or a large text size: the brand gives way first,
                // then it shrinks a little and truncates, instead of running
                // into the calories.
                Text(meta)
                    .ledgerType(.meta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .truncationMode(.tail)
                    .layoutPriority(1)
            } else {
                Text(Self.macros(protein: protein, carbs: carbs, fat: fat))
                    .ledgerType(.meta)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
        .foregroundStyle(Ledger.secondary)
    }

    nonisolated static func macros(protein: Double, carbs: Double, fat: Double) -> String {
        "P \(MacroFormat.kcal(protein)) \u{00B7} C \(MacroFormat.kcal(carbs)) \u{00B7} F \(MacroFormat.kcal(fat))"
    }
}

/// The accent "+" at the end of a picker row: adds one serving directly.
struct LedgerAddButton: View {
    let accessibilityLabel: String
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 20

    var body: some View {
        Button(action: action) {
            Image(systemName: "plus")
                .font(.system(size: glyph, weight: .semibold))
                .foregroundStyle(Ledger.accent)
                .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(accessibilityLabel)
    }
}
