import SwiftUI

// The groups of the food package import, each a ledger: the start, the
// review summary, the new foods, the conflicts with their action pickers, the
// bulk flow with its thin progress bar, and the result.

/// What an import does, a failure if the last file could not be read, and
/// the file button.
struct FoodPackageImportStart: View {
    let errorMessage: String?
    let onChooseFile: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(L10n.foodPackageImportDescription)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if let errorMessage {
                LedgerFormNote(errorMessage, tint: Ledger.destructive)
            }
            Button(action: onChooseFile) {
                Label(L10n.foodPackageChooseFile, systemImage: "doc.zipper")
            }
            .buttonStyle(.ledgerSecondaryWide)
        }
    }
}

/// How much is new, how much conflicts, and what the package could not use.
struct FoodPackageReviewSummary: View {
    let preview: FoodPackagePreview
    let errorMessage: String?
    let onChooseFile: () -> Void

    var body: some View {
        let newFoods = preview.newFoods
        let conflicts = preview.conflicts.foods.count + preview.conflicts.recipes.count
        VStack(alignment: .leading, spacing: 8) {
            LedgerSectionHeader(L10n.ledgerPackageReview)
            if let errorMessage {
                LedgerFormNote(errorMessage, tint: Ledger.destructive)
                    .padding(.top, 4)
            }
            Text(L10n.foodPackageNewCounts(
                foods: newFoods.items.isEmpty ? newFoods.count : newFoods.items.count,
                recipes: preview.newRecipes.count
            ))
            .ledgerType(.bodyStrong)
            .foregroundStyle(Ledger.ink)
            .padding(.top, 4)
            if newFoods.ingredientOnly > 0 {
                LedgerFormNote(L10n.foodPackageIngredientOnly(newFoods.ingredientOnly))
            }
            LedgerFormNote(conflicts > 0 ? L10n.foodPackageConflictCount(conflicts) : L10n.foodPackageNoConflicts)
            ForEach(Array(preview.issues.enumerated()), id: \.offset) { _, issue in
                LedgerFormNote(issue.message)
            }
            Button(L10n.foodPackageChooseFile, action: onChooseFile)
                .buttonStyle(.ledgerTertiary)
        }
    }
}

/// The foods the import would create, each with the way out of it.
struct FoodPackageNewFoodsGroup: View {
    let items: [FoodPackageNewFoodItem]
    @Binding var mappings: [String: Food]
    let onChoose: (FoodPackageNewFoodItem) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.foodPackageNewFoodsHeader(items.count - mappings.count))
            ForEach(items) { item in
                FoodPackageNewFoodRow(
                    item: item,
                    mapped: mappings[item.ref],
                    onChoose: { onChoose(item) },
                    onUndo: { mappings[item.ref] = nil }
                )
            }
            LedgerFormNote(L10n.foodPackageNewFoodsFooter)
                .padding(.top, 10)
        }
    }
}

/// One food the import would create, with the way out of it: standing one of the
/// user's own foods in for it. A chosen food is shown with an undo.
private struct FoodPackageNewFoodRow: View {
    let item: FoodPackageNewFoodItem
    let mapped: Food?
    let onChoose: () -> Void
    let onUndo: () -> Void

    private var detail: String {
        let unit = ServingUnit(rawValue: item.servingUnit)?.displayName ?? item.servingUnit
        return "\(MacroFormat.nutrient(item.servingSize)) \(unit) \u{00B7} \(MacroFormat.nutrient(item.calories)) kcal"
    }

    private var recipeNames: String {
        let names = item.recipes.prefix(2).map(\.name).joined(separator: ", ")
        let more = item.recipes.count - 2
        return more > 0 ? "\(names) +\(more)" : names
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(item.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                    if item.isIngredient {
                        LedgerStatusText(text: L10n.foodPackageIngredientBadge)
                    }
                }
                if let brand = item.brand, !brand.isEmpty {
                    Text(brand)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
                Text(detail)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                if !item.recipes.isEmpty {
                    Text(L10n.foodPackageUsedIn(recipeNames))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .opacity(mapped == nil ? 1 : 0.6)
            .accessibilityElement(children: .combine)

            if let mapped {
                HStack(spacing: 8) {
                    LedgerStatusText(
                        text: L10n.foodPackageWillUse(mapped.name),
                        systemImage: "checkmark",
                        tint: Ledger.positive
                    )
                    Spacer(minLength: 8)
                    Button(action: onUndo) {
                        Label(L10n.foodPackageUndoMapping, systemImage: "arrow.uturn.backward")
                    }
                    .buttonStyle(.ledgerSecondary)
                    .controlSize(.small)
                    .accessibilityHint(L10n.foodPackageUndoMappingHint(item.name))
                }
            } else {
                Button(action: onChoose) {
                    Label(L10n.foodPackageUseMyFood, systemImage: "arrow.left.arrow.right")
                }
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
                .accessibilityHint(L10n.foodPackageUseMyFoodHint(item.name))
            }
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }
}

/// "For all" with the action picker, over a group of more than one conflict.
private struct FoodPackageApplyAllRow: View {
    let value: FoodPackageAction?
    let onChange: (FoodPackageAction) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(L10n.foodPackageApplyAll)
                .ledgerType(.labelMedium)
                .foregroundStyle(Ledger.secondary)
            FoodPackageActionPicker(value: value, allowed: FoodPackageAction.allCases, onChange: onChange)
        }
        .padding(.vertical, 12)
        .ledgerDivider()
    }
}

/// Foods that match one the user already has: both side by side, and what to do.
struct FoodPackageFoodConflictsGroup: View {
    let conflicts: [FoodPackageFoodConflict]
    @Binding var actions: [String: FoodPackageAction]

    private var resolvables: [FoodPackageResolutionModel.Conflict] {
        conflicts.map(\.resolvable)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.foodPackageTabFoods(conflicts.count))
            if conflicts.count > 1 {
                FoodPackageApplyAllRow(value: FoodPackageResolutionModel.common(resolvables, state: actions)) { action in
                    actions = FoodPackageResolutionModel.applyToAll(resolvables, action: action)
                }
            }
            ForEach(conflicts) { conflict in
                FoodPackageFoodConflictRow(conflict: conflict, action: actions[conflict.ref] ?? .skip) { action in
                    actions = FoodPackageResolutionModel.set(
                        actions, conflicts: resolvables, ref: conflict.ref, action: action
                    )
                }
            }
        }
    }
}

/// Recipes that match one the user already has.
struct FoodPackageRecipeConflictsGroup: View {
    let conflicts: [FoodPackageRecipeConflict]
    @Binding var actions: [String: FoodPackageAction]

    private var resolvables: [FoodPackageResolutionModel.Conflict] {
        conflicts.map(\.resolvable)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.foodPackageTabRecipes(conflicts.count))
            if conflicts.count > 1 {
                FoodPackageApplyAllRow(value: FoodPackageResolutionModel.common(resolvables, state: actions)) { action in
                    actions = FoodPackageResolutionModel.applyToAll(resolvables, action: action)
                }
            }
            ForEach(conflicts) { conflict in
                FoodPackageRecipeConflictRow(conflict: conflict, action: actions[conflict.ref] ?? .skip) { action in
                    actions = FoodPackageResolutionModel.set(
                        actions, conflicts: resolvables, ref: conflict.ref, action: action
                    )
                }
            }
        }
    }
}

/// Skip / Replace / Keep both as an outlined segmented control: the chosen
/// action solid ink, actions the conflict does not allow in the tertiary
/// colour and disabled.
struct FoodPackageActionPicker: View {
    let value: FoodPackageAction?
    let allowed: [FoodPackageAction]
    let onChange: (FoodPackageAction) -> Void

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = Ledger.Metric.rangeHeight

    var body: some View {
        HStack(spacing: 0) {
            ForEach(FoodPackageAction.allCases) { action in
                segment(action)
            }
        }
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
    }

    private func segment(_ action: FoodPackageAction) -> some View {
        let isSelected = value == action
        let isAllowed = allowed.contains(action)
        return Button {
            onChange(action)
        } label: {
            Text(Self.label(action))
                .ledgerType(isSelected ? .labelStrong : .labelMedium)
                .foregroundStyle(isSelected ? Ledger.onInk : (isAllowed ? Ledger.ink : Ledger.tertiary))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(isSelected ? Ledger.ink : Ledger.ground)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isAllowed)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    static func label(_ action: FoodPackageAction) -> String {
        switch action {
        case .skip: L10n.foodPackageSkip
        case .replace: L10n.foodPackageReplace
        case .keepBoth: L10n.foodPackageKeepBoth
        }
    }
}

private struct FoodPackageFoodConflictRow: View {
    let conflict: FoodPackageFoodConflict
    let action: FoodPackageAction
    let onChange: (FoodPackageAction) -> Void

    private var reasonLabel: String {
        switch conflict.reason {
        case "barcode": L10n.foodPackageReasonBarcode
        case "name_brand": L10n.foodPackageReasonName
        default: L10n.foodPackageReasonBarcodeAndName
        }
    }

    private var notes: [String] {
        conflict.notes.compactMap { note -> String? in
            switch note {
            case "replace_changes_history":
                L10n.foodPackageNoteHistory(
                    entries: conflict.existing.entryCount,
                    recipes: conflict.existing.recipeCount
                )
            case "replace_unit_blocked": L10n.foodPackageNoteUnitBlocked
            case "barcode_dropped_on_keep_both": action == .keepBoth ? L10n.foodPackageNoteBarcodeDropped : nil
            case "skip_may_copy_for_recipe": action == .skip ? L10n.foodPackageNoteSkipCopy : nil
            case "shared_target": L10n.foodPackageNoteSharedTarget
            default: nil
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            LedgerStatusText(text: reasonLabel)
            if !conflict.alsoMatches.isEmpty {
                LedgerFormNote(L10n.foodPackageAlsoMatches(conflict.alsoMatches.map(\.name).joined(separator: ", ")))
            }
            HStack(alignment: .top, spacing: 16) {
                FoodPackageFoodSide(title: L10n.foodPackageIncoming, item: conflict.incoming)
                FoodPackageFoodSide(title: L10n.foodPackageExisting, item: conflict.existing.summary)
            }
            FoodPackageActionPicker(value: action, allowed: conflict.allowed, onChange: onChange)
            ForEach(notes, id: \.self) { note in
                Label(note, systemImage: "info.circle")
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }
}

private struct FoodPackageRecipeConflictRow: View {
    let conflict: FoodPackageRecipeConflict
    let action: FoodPackageAction
    let onChange: (FoodPackageAction) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 16) {
                FoodPackageRecipeSide(
                    title: L10n.foodPackageIncoming,
                    name: conflict.incoming.name,
                    ingredients: conflict.incoming.ingredients,
                    imageUrl: conflict.incoming.imageUrl
                )
                FoodPackageRecipeSide(
                    title: L10n.foodPackageExisting,
                    name: conflict.existing.name,
                    ingredients: conflict.existing.ingredients,
                    imageUrl: conflict.existing.imageUrl
                )
            }
            FoodPackageActionPicker(value: action, allowed: conflict.allowed, onChange: onChange)
            if conflict.notes.contains("replace_changes_history") {
                Label(L10n.foodPackageNoteRecipeHistory(conflict.existing.entryCount), systemImage: "info.circle")
                    .ledgerType(.label)
                    .foregroundStyle(action == .replace ? Ledger.destructive : Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }
}

/// One side of a food conflict: where it comes from, the photo, the name and
/// brand, then serving, calories, macros and barcode in mono.
private struct FoodPackageFoodSide: View {
    let title: String
    let item: FoodPackageFoodSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
            FoodPackageThumbnail(imageUrl: item.imageUrl)
            Text(item.name)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
            if let brand = item.brand {
                Text(brand)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
            Group {
                Text("\(MacroFormat.nutrient(item.servingSize)) \(item.servingUnit.replacingOccurrences(of: "_", with: " "))")
                Text("\(MacroFormat.nutrient(item.calories)) kcal")
                    .foregroundStyle(Ledger.ink)
                Text(LedgerMacroLine.macros(protein: item.protein, carbs: item.carbs, fat: item.fat))
                if let barcode = item.barcode {
                    Text(barcode)
                }
            }
            .ledgerType(.meta)
            .foregroundStyle(Ledger.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// One side of a recipe conflict: where it comes from, the photo, the name and
/// the ingredients.
private struct FoodPackageRecipeSide: View {
    let title: String
    let name: String
    let ingredients: [String]
    let imageUrl: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
            FoodPackageThumbnail(imageUrl: imageUrl)
            Text(name)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
            Text(L10n.foodPackageIngredients(ingredients.count))
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
            Text(ingredients.joined(separator: ", "))
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// The outcome of a reviewed import.
struct FoodPackageResultGroup: View {
    let result: FoodPackageImportResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(L10n.foodPackageResultTitle, systemImage: "checkmark")
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.positive)
            VStack(alignment: .leading, spacing: 0) {
                Text(L10n.foodPackageResultFoods(
                    created: result.created.foods, replaced: result.replaced.foods,
                    keptBoth: result.keptBoth.foods, skipped: result.skipped.foods
                ))
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .ledgerDivider()
                Text(L10n.foodPackageResultRecipes(
                    created: result.created.recipes, replaced: result.replaced.recipes,
                    keptBoth: result.keptBoth.recipes, skipped: result.skipped.recipes
                ))
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .ledgerDivider()
            }
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.ink)
            ForEach(Array(result.issues.enumerated()), id: \.offset) { _, issue in
                LedgerFormNote(issue.message)
            }
        }
    }
}

/// A package too big to review: what it holds, the start button, then the
/// progress on a thin bar with Stop, and the summary once it has run.
struct FoodPackageBulkGroup: View {
    let info: BulkPackageInfo
    let run: BulkImportRun
    let isLocal: Bool
    let errorMessage: String?
    let onStart: () -> Void
    let onStop: () -> Void
    let onChooseFile: () -> Void

    var body: some View {
        if let summary = run.summary {
            FoodPackageBulkSummary(summary: summary, isLocal: isLocal)
        } else {
            VStack(alignment: .leading, spacing: 22) {
                FoodPackageBulkInfo(
                    info: info,
                    isLocal: isLocal,
                    wasStopped: run.wasStopped,
                    failure: run.failure ?? errorMessage
                )
                if run.isRunning {
                    FoodPackageBulkProgress(progress: run.progress, onStop: onStop)
                } else {
                    VStack(spacing: 10) {
                        Button(L10n.bulkImportButton(info.foodCount), action: onStart)
                            .buttonStyle(.ledgerPrimaryWide)
                            .controlSize(.large)
                        Button(L10n.foodPackageChooseFile, action: onChooseFile)
                            .buttonStyle(.ledgerTertiary)
                    }
                }
            }
        }
    }
}

private struct FoodPackageBulkInfo: View {
    let info: BulkPackageInfo
    let isLocal: Bool
    let wasStopped: Bool
    let failure: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(L10n.bulkImportHeadline(info.foodCount))
                .ledgerType(.title)
                .foregroundStyle(Ledger.ink)
            Text(L10n.bulkImportDetails(images: info.imageCount, sizeMB: info.fileBytes / (1024 * 1024)))
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
            Group {
                Text(L10n.bulkImportNoPreview)
                if !isLocal {
                    Text(L10n.bulkImportUploadNote)
                }
            }
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.ink)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, 6)
            if info.recipeCount > 0 {
                LedgerFormNote(L10n.bulkImportRecipesIgnored(info.recipeCount))
            }
            if wasStopped {
                LedgerFormNote(L10n.bulkImportStopped)
            }
            if let failure {
                LedgerFormNote(failure, tint: Ledger.destructive)
            }
        }
    }
}

private struct FoodPackageBulkProgress: View {
    let progress: BulkImportProgress?
    let onStop: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ProgressView(
                value: Double(progress?.processed ?? 0),
                total: Double(max(progress?.total ?? 1, 1))
            )
            // Set here too: this screen is also the root of a sheet (a package
            // opened from another app), where the app-wide style may not reach.
            .progressViewStyle(LedgerProgressViewStyle())
            Text(L10n.bulkImportProgress(done: progress?.processed ?? 0, total: progress?.total ?? 0))
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
            Button(role: .destructive, action: onStop) {
                Text(L10n.bulkImportStop)
            }
            .buttonStyle(.ledgerSecondaryWide)
            .padding(.top, 4)
        }
    }
}

private struct FoodPackageBulkSummary: View {
    let summary: BulkImportSummary
    let isLocal: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(L10n.bulkImportDone, systemImage: "checkmark")
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.positive)
            Text(L10n.bulkImportResult(
                created: summary.created, skipped: summary.skipped, invalid: summary.invalid
            ))
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.ink)
            .fixedSize(horizontal: false, vertical: true)
            if summary.images + summary.imagesFailed > 0 {
                LedgerFormNote(L10n.bulkImportPhotos(stored: summary.images, failed: summary.imagesFailed))
            }
            if summary.recipesIgnored > 0 {
                LedgerFormNote(L10n.bulkImportRecipesIgnored(summary.recipesIgnored))
            }
            if summary.created > 0, !isLocal {
                LedgerFormNote(L10n.bulkImportUploadNote)
            }
            ForEach(Array(summary.issues.prefix(5).enumerated()), id: \.offset) { _, issue in
                LedgerFormNote(issue)
            }
        }
    }
}
