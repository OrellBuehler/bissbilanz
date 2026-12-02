import SwiftUI

/// Nutri-Score, NOVA group, additives and ingredients of a food as ledger rows
/// under the caller's "Quality" header (food detail, the log form). Each row
/// is a `LedgerRow`; the scale letters sit on the official Nutri-Score and NOVA
/// colours (tokens in `Ledger`), the rest of the language stays ink.
struct FoodQualityRows: View {
    let food: Food

    static func hasContent(_ food: Food) -> Bool {
        food.nutriScore != nil || food.novaGroup != nil
            || !(food.additives?.isEmpty ?? true) || !(food.ingredientsText?.isEmpty ?? true)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let nutriScore = food.nutriScore {
                FoodQualityScaleRow(label: L10n.nutriScore, suffix: nil, value: nutriScore.uppercased()) {
                    NutriScoreLetters(score: nutriScore)
                }
            }
            if let novaGroup = food.novaGroup, (1 ... 4).contains(novaGroup) {
                FoodQualityScaleRow(
                    label: L10n.novaGroup,
                    suffix: L10n.novaGroupDescription(novaGroup),
                    value: "\(novaGroup)"
                ) {
                    FoodQualityScaleMark(
                        text: String(novaGroup),
                        fill: Ledger.nova[novaGroup - 1],
                        textColor: Ledger.onNova[novaGroup - 1]
                    )
                }
            }
            if let additives = food.additives, !additives.isEmpty {
                FoodAdditivesRows(additives: additives)
            }
            if let ingredients = food.ingredientsText, !ingredients.isEmpty {
                FoodIngredientsRow(text: ingredients)
            }
        }
        .ledgerHidingLastDivider()
    }
}

/// A quality row: label (and suffix) left, a scale mark right, hairline below.
private struct FoodQualityScaleRow<Mark: View>: View {
    let label: String
    let suffix: String?
    let value: String
    @ViewBuilder let mark: Mark

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(label)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                if let suffix {
                    Text(suffix)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            mark
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.detailRowHeight)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue([value, suffix].compactMap { $0 }.joined(separator: ", "))
    }
}

/// The five Nutri-Score letters in mono, the food's own one on its colour.
private struct NutriScoreLetters: View {
    let score: String

    private static let letters = ["A", "B", "C", "D", "E"]

    var body: some View {
        let active = Self.letters.firstIndex { $0.caseInsensitiveCompare(score) == .orderedSame }
        HStack(spacing: 2) {
            ForEach(Self.letters.indices, id: \.self) { index in
                if index == active {
                    FoodQualityScaleMark(
                        text: Self.letters[index],
                        fill: Ledger.nutriScore[index],
                        textColor: Ledger.onNutriScore[index]
                    )
                } else {
                    Text(Self.letters[index])
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.tertiary)
                        .frame(width: 22, height: 22)
                }
            }
        }
    }
}

/// One letter or number on a scale colour: 22 square, radius 4, mono.
private struct FoodQualityScaleMark: View {
    let text: String
    let fill: Color
    let textColor: Color

    var body: some View {
        Text(text)
            .font(.geistMono(12, weight: .semibold, relativeTo: .caption))
            .foregroundStyle(textColor)
            .frame(width: 22, height: 22)
            .background(fill, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
    }
}

/// "Additives 3", then each additive on its own secondary line.
private struct FoodAdditivesRows: View {
    let additives: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            LedgerRow(
                label: L10n.additives,
                value: "\(additives.count)",
                minHeight: Ledger.Metric.detailRowHeight,
                showsDivider: false
            )
            ForEach(additives, id: \.self) { additive in
                Text(Self.format(additive))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }

    static func format(_ raw: String) -> String {
        var text = raw.trimmingCharacters(in: .whitespaces)
        if text.hasPrefix("en:") { text = String(text.dropFirst(3)) }
        let parts = text.components(separatedBy: " - ")
        if parts.count >= 2 {
            let code = parts[0].trimmingCharacters(in: .whitespaces).uppercased()
            let name = parts[1].trimmingCharacters(in: .whitespaces).capitalized
            return "\(code) - \(name)"
        }
        return text.uppercased()
    }
}

/// The ingredients text under its label; a long list folds to three lines.
private struct FoodIngredientsRow: View {
    let text: String

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var isLong: Bool {
        text.count > 150
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if isLong {
                Button {
                    withAnimation(reduceMotion ? nil : .snappy) { isExpanded.toggle() }
                } label: {
                    HStack {
                        label
                        LedgerRowMark(systemImage: isExpanded ? "chevron.up" : "chevron.down")
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.ledgerPress)
                .accessibilityLabel(L10n.ingredients)
                .accessibilityValue(isExpanded ? L10n.collapse : L10n.expand)
            } else {
                label
            }
            Text(text)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(isLong && !isExpanded ? 3 : nil)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }

    private var label: some View {
        Text(L10n.ingredients)
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
