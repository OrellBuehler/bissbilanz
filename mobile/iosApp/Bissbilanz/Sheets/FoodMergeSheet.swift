import SwiftUI

/// The foods handed to `FoodMergeSheet`, as a `sheet(item:)` payload.
struct FoodMergeCandidates: Identifiable {
    let id = UUID()
    let foods: [Food]
    var keeperId: String?
}

/// Review step for `POST /api/foods/merge`, shared by duplicate detection, the
/// food detail's "Merge into…" and the Foods tab's multi-select. The user picks
/// the food to keep, then sees what the merged food ends up with: a summary of
/// the fields that matter for tracking (with every difference one tap away),
/// or a git-style diff of every field where any dropped value can be taken
/// instead. The preview mirrors the server's merge rules via `FoodMergePlan`.
///
/// Laid out as ledgers: the foods with their letters and a radio for the
/// keeper, the count of differences over Summary / Diff underline tabs, then
/// the differences; Merge sits in the bottom bar.
struct FoodMergeSheet: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(\.dismiss) private var dismiss

    let foods: [Food]
    var onMerged: (Food) -> Void

    @State private var keeperId: String
    /// Field key → id of the food whose value the user picked in the diff.
    @State private var overrides: [String: String] = [:]
    @State private var mode: FoodMergeMode = .summary
    @State private var showsAllDifferences = false
    @State private var isMerging = false
    @State private var errorMessage: String?

    init(candidates: FoodMergeCandidates, onMerged: @escaping (Food) -> Void) {
        foods = candidates.foods
        self.onMerged = onMerged
        let initial = candidates.keeperId
            ?? candidates.foods.first(where: \.isFavorite)?.id
            ?? candidates.foods.first?.id
            ?? ""
        _keeperId = State(initialValue: initial)
    }

    private var diffs: [FoodMergeFieldDiff] {
        FoodMergePlan.diffs(foods: foods, keeperId: keeperId, overrides: overrides)
            .filter(\.differs)
    }

    private var servingNote: FoodMergeServingNote {
        let servingId = FoodMergePlan.servingFoodId(foods: foods, keeperId: keeperId, overrides: overrides)
        return FoodMergePlan.servingNote(foods: foods, servingFoodId: servingId)
    }

    private var formatter: FoodMergeFormatter {
        FoodMergeFormatter(foods: foods, keeperId: keeperId)
    }

    var body: some View {
        let diffs = self.diffs
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    LedgerScreenHeader(title: L10n.foodsMergeTitle) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                            .disabled(isMerging)
                    }
                    .padding(.top, 16)
                    FoodMergeKeeperSection(
                        foods: foods,
                        keeperId: keeperId,
                        formatter: formatter,
                        onPick: { pickKeeper($0) }
                    )
                    FoodMergeOverview(count: diffs.count, servingNote: servingNote, mode: $mode)
                    if !diffs.isEmpty {
                        switch mode {
                        case .summary:
                            FoodMergeSummary(
                                diffs: diffs,
                                foods: foods,
                                keeperId: keeperId,
                                formatter: formatter,
                                showsAll: $showsAllDifferences
                            )
                        case .diff:
                            FoodMergeDiffList(
                                diffs: diffs,
                                foods: foods,
                                formatter: formatter,
                                canPick: { canPick($0, $1) },
                                onPick: { pick($0, from: $1) }
                            )
                        }
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button {
                        Task { await merge() }
                    } label: {
                        HStack(spacing: 8) {
                            if isMerging {
                                ProgressView()
                            }
                            Text(L10n.foodsMergeConfirm)
                        }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(foods.count < 2 || isMerging)
                }
            }
            .navigationTitle(L10n.foodsMergeTitle)
            .toolbar(.hidden, for: .navigationBar)
            .interactiveDismissDisabled(isMerging)
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
    }

    private func pickKeeper(_ food: Food) {
        guard keeperId != food.id else { return }
        keeperId = food.id
        overrides = [:]
    }

    /// Whether `food`'s value of `diff` can be taken instead of the one the
    /// merge would keep.
    private func canPick(_ diff: FoodMergeFieldDiff, _ food: Food) -> Bool {
        let value = diff.values[food.id] ?? .empty
        guard value != diff.result, !value.isEmpty else { return false }
        return FoodMergePlan.canPick(
            key: diff.key, from: food.id, foods: foods, keeperId: keeperId, overrides: overrides
        )
    }

    /// Takes `key` from `foodId`, or drops the pick when that value is what
    /// the merge would produce on its own anyway. The serving is one choice,
    /// so amount and unit are picked together.
    private func pick(_ key: String, from foodId: String) {
        if FoodMergePlan.servingKeys.contains(key) {
            for servingKey in FoodMergePlan.servingKeys {
                if foodId == keeperId {
                    overrides.removeValue(forKey: servingKey)
                } else {
                    overrides[servingKey] = foodId
                }
            }
            return
        }
        let servingOverrides = overrides.filter { FoodMergePlan.servingKeys.contains($0.key) }
        let automatic = FoodMergePlan.diffs(foods: foods, keeperId: keeperId, overrides: servingOverrides)
            .first { $0.key == key }
        if let automatic, automatic.values[foodId] == automatic.result {
            overrides.removeValue(forKey: key)
        } else {
            overrides[key] = foodId
        }
    }

    private func merge() async {
        guard !isMerging else { return }
        isMerging = true
        defer { isMerging = false }
        let submission = FoodMergePlan.submission(foods: foods, keeperId: keeperId, overrides: overrides)
        do {
            let merged = try await foodRepository.mergeFoods(
                keeperId: submission.keeperId,
                sourceIds: submission.sourceIds,
                overrides: submission.overrides
            )
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            dismiss()
            onMerged(merged)
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            errorMessage = L10n.foodsMergeFailed
        }
    }
}

enum FoodMergeMode: Hashable {
    case summary
    case diff
}

// MARK: - Formatting

/// The text the review shows for a food and a field value.
private struct FoodMergeFormatter {
    let foods: [Food]
    let keeperId: String

    func food(_ id: String) -> Food? {
        foods.first { $0.id == id }
    }

    /// "A", "B", … — duplicates often share a name, so rows refer to each
    /// food by the letter shown next to it in the keeper list.
    func tag(_ food: Food) -> String {
        let index = foods.firstIndex(where: { $0.id == food.id }) ?? 0
        return String(Character(UnicodeScalar(UInt8(65 + index % 26))))
    }

    func display(_ value: FoodMergeValue, key: String, food: Food?) -> String {
        switch value {
        case .empty:
            return "\u{2014}"
        case let .flag(flag):
            return flag ? L10n.foodMergeYes : L10n.foodMergeNo
        case let .list(items):
            return items.joined(separator: ", ")
        case let .text(text):
            if key == "servingUnit" { return ServingUnit(rawValue: text)?.displayName ?? text }
            return text
        case let .number(number):
            if key == "servingSize" {
                return "\(MacroFormat.nutrient(number)) \(food?.servingUnit.displayName ?? "")"
            }
            if key == "novaGroup" { return "\(Int(number))" }
            if let unit = unit(for: key) { return "\(nutrientAmount(number)) \(unit)" }
            return MacroFormat.nutrient(number)
        }
    }

    /// Whether a value reads as a figure (mono) rather than as text.
    func isNumeric(_ value: FoodMergeValue) -> Bool {
        if case .number = value { return true }
        return false
    }

    /// Up to three decimals, so a rescaled value shows what will be saved
    /// rather than a rounded-off one.
    private func nutrientAmount(_ number: Double) -> String {
        number.formatted(.number.precision(.fractionLength(0 ... 3)).grouping(.never).locale(DateFormatting.numberLocale))
    }

    private func unit(for key: String) -> String? {
        switch key {
        case "calories": "kcal"
        case "protein", "carbs", "fat", "fiber": "g"
        default: NutrientCatalog.all.first { $0.key == key }?.unit
        }
    }

    func label(_ key: String) -> String {
        switch key {
        case "name": L10n.name
        case "brand": L10n.brand
        case "servingSize": L10n.servingSize
        case "servingUnit": L10n.foodMergeServingUnit
        case "barcode": L10n.barcode
        case "isFavorite": L10n.favorite
        case "nutriScore": L10n.nutriScore
        case "novaGroup": L10n.novaGroup
        case "additives": L10n.additives
        case "ingredientsText": L10n.ingredients
        case "imageUrl": L10n.foodMergePhoto
        default: nutrientDisplayName(key)
        }
    }

    /// Subtle note that a per-serving value was converted to the merged serving.
    func scaledHint(_ food: Food) -> String {
        L10n.foodMergeScaledFrom("\(MacroFormat.nutrient(food.servingSize)) \(food.servingUnit.displayName)")
    }
}

/// A food's letter: solid ink for the keeper, outlined for the others.
private struct FoodMergeTag: View {
    let letter: String
    let isKeeper: Bool
    let name: String

    @ScaledMetric(relativeTo: .caption) private var side: CGFloat = 22

    var body: some View {
        Text(letter)
            .ledgerType(.metaLargeStrong)
            .foregroundStyle(isKeeper ? Ledger.onInk : Ledger.ink)
            .frame(width: side, height: side)
            .background(Circle().fill(isKeeper ? Ledger.ink : Ledger.ground))
            .overlay {
                Circle().strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
            .accessibilityLabel(name)
    }
}

/// A field value as the review shows it: the photo for the image field, mono
/// figures for numbers, text otherwise.
private struct FoodMergeValueView: View {
    let value: FoodMergeValue
    let key: String
    let food: Food?
    let formatter: FoodMergeFormatter

    var body: some View {
        if key == "imageUrl", case let .text(url) = value {
            FoodImageView(imageUrl: url)
                .frame(width: 36, height: 36)
                .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                .accessibilityLabel(L10n.foodMergePhoto)
        } else {
            Text(formatter.display(value, key: key, food: food))
                .ledgerType(formatter.isNumeric(value) ? .rowValue : .bodyDense)
                .multilineTextAlignment(.leading)
                .lineLimit(key == "ingredientsText" ? 3 : 2)
        }
    }
}

// MARK: - Keeper

/// Every food as a row with a radio, its letter, name, brand and a mono line
/// of its macros and serving; the picked one is kept, the others merged in.
private struct FoodMergeKeeperSection: View {
    let foods: [Food]
    let keeperId: String
    let formatter: FoodMergeFormatter
    let onPick: (Food) -> Void

    var body: some View {
        LedgerFormSection(L10n.foodMergeKeepSection, footer: L10n.foodMergeKeepFooter) {
            ForEach(foods) { food in
                Button {
                    onPick(food)
                } label: {
                    FoodMergeKeeperRow(food: food, isKeeper: food.id == keeperId, tag: formatter.tag(food))
                }
                .buttonStyle(.ledgerPress)
                .accessibilityAddTraits(food.id == keeperId ? .isSelected : [])
            }
        }
    }
}

private struct FoodMergeKeeperRow: View {
    let food: Food
    let isKeeper: Bool
    let tag: String

    private var metaLine: String {
        let macros = LedgerMacroLine.macros(protein: food.protein, carbs: food.carbs, fat: food.fat)
        let serving = "\(MacroFormat.nutrient(food.servingSize)) \(food.servingUnit.displayName)"
        return "\(MacroFormat.kcal(food.calories)) kcal \u{00B7} \(macros) \u{00B7} \(serving)"
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: isKeeper ? "checkmark.circle.fill" : "circle")
                .font(.ledger(.title3))
                .foregroundStyle(isKeeper ? Ledger.ink : Ledger.tertiary)
                .accessibilityHidden(true)
            FoodMergeTag(letter: tag, isKeeper: isKeeper, name: food.name)
            VStack(alignment: .leading, spacing: 3) {
                Text(food.name)
                    .ledgerType(.body)
                    .foregroundStyle(Ledger.ink)
                if let brand = food.brand, !brand.isEmpty {
                    Text(brand)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
                Text(metaLine)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(isKeeper ? L10n.foodMergeKeepBadge : L10n.foodMergeRemoveBadge)
                .ledgerType(isKeeper ? .labelStrong : .label)
                .foregroundStyle(isKeeper ? Ledger.ink : Ledger.secondary)
        }
        .padding(.vertical, 10)
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
        .contentShape(Rectangle())
        .ledgerDivider()
    }
}

// MARK: - Overview

/// How many fields differ, the Summary / Diff tabs, and what happens to the
/// serving.
private struct FoodMergeOverview: View {
    let count: Int
    let servingNote: FoodMergeServingNote
    @Binding var mode: FoodMergeMode

    private var note: String? {
        guard count > 0 else { return L10n.foodMergeIdentical }
        switch servingNote {
        case .same: return nil
        case .sameUnit: return L10n.foodMergeServingRescaled
        case .convertibleUnits: return L10n.foodMergeServingUnitsConvert
        case .incompatibleUnits: return L10n.foodMergeServingIncompatible
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(L10n.foodMergeDifferenceCount(count))
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)
                .accessibilityAddTraits(.isHeader)
            if count > 0 {
                LedgerUnderlineTabs(selection: $mode, tabs: [FoodMergeMode.summary, .diff]) { mode in
                    mode == .summary ? L10n.foodMergeModeSummary : L10n.foodMergeModeDiff
                }
            }
            if let note {
                LedgerFormNote(note)
            }
        }
    }
}

// MARK: - Summary

/// The key differences (or all of them): label and merged value, the dropped
/// values struck through with their food's letter, and where a value came from.
private struct FoodMergeSummary: View {
    let diffs: [FoodMergeFieldDiff]
    let foods: [Food]
    let keeperId: String
    let formatter: FoodMergeFormatter
    @Binding var showsAll: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var keyDiffs: [FoodMergeFieldDiff] {
        diffs.filter { FoodMergePlan.keyFieldKeys.contains($0.key) }
    }

    var body: some View {
        let keyDiffs = self.keyDiffs
        let shown = showsAll ? diffs : keyDiffs
        LedgerFormSection(showsAll ? L10n.foodMergeAllDifferences : L10n.foodMergeKeyDifferences) {
            if shown.isEmpty {
                LedgerFormNote(L10n.foodMergeNoKeyDifferences)
                    .padding(.vertical, 12)
            }
            ForEach(shown) { diff in
                FoodMergeSummaryRow(diff: diff, foods: foods, keeperId: keeperId, formatter: formatter)
            }
            if diffs.count > keyDiffs.count {
                Button {
                    withAnimation(reduceMotion ? nil : .default) { showsAll.toggle() }
                } label: {
                    Label(
                        showsAll ? L10n.foodMergeShowKeyOnly : L10n.foodMergeShowAll(diffs.count),
                        systemImage: showsAll ? "chevron.up" : "chevron.down"
                    )
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.ledgerTertiary)
                .padding(.top, 6)
            }
        }
    }
}

private struct FoodMergeSummaryRow: View {
    let diff: FoodMergeFieldDiff
    let foods: [Food]
    let keeperId: String
    let formatter: FoodMergeFormatter

    var body: some View {
        let resultFood = formatter.food(diff.resultFoodId)
        let dropped = foods.filter { diff.values[$0.id] != diff.result }
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(formatter.label(diff.key))
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                FoodMergeValueView(value: diff.result, key: diff.key, food: resultFood, formatter: formatter)
                    .fontWeight(.semibold)
                    .foregroundStyle(Ledger.ink)
            }
            ForEach(dropped) { food in
                HStack(spacing: 6) {
                    FoodMergeTag(letter: formatter.tag(food), isKeeper: false, name: food.name)
                    FoodMergeValueView(value: diff.values[food.id] ?? .empty, key: diff.key, food: food, formatter: formatter)
                        .strikethrough()
                        .foregroundStyle(Ledger.secondary)
                }
            }
            if diff.resultFoodId != keeperId, let resultFood {
                Text(diff.isOverridden
                    ? L10n.foodMergeTakenFrom("\(formatter.tag(resultFood)) \u{00B7} \(resultFood.name)")
                    : L10n.foodMergeFilledFrom("\(formatter.tag(resultFood)) \u{00B7} \(resultFood.name)"))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
            if diff.scaledFoodIds.contains(diff.resultFoodId), let resultFood {
                Text(formatter.scaledHint(resultFood))
                    .ledgerType(.caption)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Diff

/// Every differing field as its own ledger, one line per food: "+" for the
/// value the merge keeps, "−" for a dropped one, which a tap takes instead.
private struct FoodMergeDiffList: View {
    let diffs: [FoodMergeFieldDiff]
    let foods: [Food]
    let formatter: FoodMergeFormatter
    let canPick: (FoodMergeFieldDiff, Food) -> Bool
    let onPick: (String, String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            ForEach(diffs) { diff in
                LedgerFormSection(formatter.label(diff.key)) {
                    ForEach(foods) { food in
                        FoodMergeDiffLine(
                            diff: diff,
                            food: food,
                            formatter: formatter,
                            canPick: canPick(diff, food)
                        ) {
                            onPick(diff.key, food.id)
                        }
                    }
                }
            }
            LedgerFormNote(L10n.foodMergeDiffFooter)
        }
    }
}

private struct FoodMergeDiffLine: View {
    let diff: FoodMergeFieldDiff
    let food: Food
    let formatter: FoodMergeFormatter
    let canPick: Bool
    let onPick: () -> Void

    private var value: FoodMergeValue {
        diff.values[food.id] ?? .empty
    }

    private var isKept: Bool {
        value == diff.result
    }

    var body: some View {
        Button {
            guard canPick else { return }
            onPick()
        } label: {
            HStack(spacing: 10) {
                Image(systemName: isKept ? "plus" : "minus")
                    .font(.ledger(.caption, weight: .bold))
                    .foregroundStyle(isKept ? Ledger.positive : Ledger.destructive)
                    .frame(width: 14)
                    .accessibilityHidden(true)
                FoodMergeTag(letter: formatter.tag(food), isKeeper: food.id == formatter.keeperId, name: food.name)
                VStack(alignment: .leading, spacing: 2) {
                    FoodMergeValueView(value: value, key: diff.key, food: food, formatter: formatter)
                        .foregroundStyle(isKept ? Ledger.ink : Ledger.secondary)
                    if diff.scaledFoodIds.contains(food.id) {
                        Text(formatter.scaledHint(food))
                            .ledgerType(.caption)
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if isKept, diff.resultFoodId == food.id {
                    Image(systemName: "checkmark")
                        .font(.ledger(.caption, weight: .semibold))
                        .foregroundStyle(Ledger.positive)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 10)
            .frame(minHeight: Ledger.Metric.rowHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .ledgerDivider()
        .accessibilityAddTraits(isKept ? .isSelected : [])
    }
}
