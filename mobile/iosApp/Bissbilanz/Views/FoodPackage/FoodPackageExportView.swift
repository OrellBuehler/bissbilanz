import SwiftUI

/// Export foods and recipes as one shareable zip — the iOS counterpart of the
/// web's FoodPackageExportDialog. Presented as a sheet from the foods list
/// (everything, by brand/label, or the foods picked in multi-select) and from
/// a recipe (that recipe only).
struct FoodPackageExportView: View {
    enum Mode: Hashable { case all, filter, selected }

    struct FacetOption: Identifiable {
        let value: String
        let count: Int
        var id: String { value }
    }

    /// Pre-selected recipes (sharing one recipe); empty for the foods list.
    var recipeIds: [String] = []
    /// Pre-selected foods (the foods list's multi-select); empty otherwise.
    var foodIds: [String] = []

    @Environment(BissbilanzAPI.self) private var api
    @Environment(AppModeManager.self) private var appMode
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(SyncManager.self) private var syncManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    @State private var mode: Mode
    @State private var includeRecipes: Bool
    @State private var brands: Set<String> = []
    @State private var labels: Set<String> = []
    @State private var facetQuery = ""
    @State private var brandOptions: [FoodBrandStat] = []
    @State private var labelOptions: [FoodLabelStat] = []
    @State private var summary: FoodPackageSummary?
    @State private var loadingSummary = false
    @State private var exporting = false
    @State private var exported: ExportedArchive?
    @State private var errorMessage: String?

    init(recipeIds: [String] = [], foodIds: [String] = []) {
        self.recipeIds = recipeIds
        self.foodIds = foodIds
        _mode = State(initialValue: recipeIds.isEmpty && foodIds.isEmpty ? .all : .selected)
        // Picked foods export just those unless the user opts into the recipes
        // using them, like the web dialog.
        _includeRecipes = State(initialValue: foodIds.isEmpty)
    }

    private var recipesOnly: Bool { !recipeIds.isEmpty }
    private var hasPreselection: Bool { !recipeIds.isEmpty || !foodIds.isEmpty }

    private var backend: any FoodPackageBackend {
        FoodPackageBackends.make(
            appMode: appMode, api: api, foodRepository: foodRepository,
            recipeRepository: recipeRepository, syncManager: syncManager, context: modelContext
        )
    }

    private var selection: FoodPackageSelection? {
        switch mode {
        case .all:
            recipesOnly
                ? FoodPackageSelection(includeRecipes: "all")
                : FoodPackageSelection(all: true, includeRecipes: includeRecipes ? "all" : "none")
        case .selected:
            FoodPackageSelection(
                foodIds: foodIds.isEmpty ? nil : foodIds,
                recipeIds: recipeIds.isEmpty ? nil : recipeIds,
                includeRecipes: includeRecipes && !foodIds.isEmpty ? "related" : "none"
            )
        case .filter:
            brands.isEmpty && labels.isEmpty
                ? nil
                : FoodPackageSelection(
                    brands: brands.isEmpty ? nil : brands.sorted(),
                    labels: labels.isEmpty ? nil : labels.sorted(),
                    includeRecipes: includeRecipes ? "related" : "none"
                )
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    LedgerScreenHeader(title: recipesOnly ? L10n.foodPackageShareRecipe : L10n.foodPackageExportTitle) {
                        Button(L10n.cancel) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)

                    FoodPackageExportOptions(
                        mode: $mode,
                        includeRecipes: $includeRecipes,
                        modes: [.all, hasPreselection ? .selected : .filter],
                        preselectedCount: recipeIds.count + foodIds.count,
                        recipesOnly: recipesOnly
                    )

                    if mode == .filter {
                        RecipeSearchField(query: $facetQuery, prompt: L10n.ledgerPackageSearchFilters)
                        FoodPackageFacetGroup(
                            title: L10n.foodPackageBrands,
                            options: brandOptions.map { FacetOption(value: $0.brand, count: $0.count) },
                            query: facetQuery,
                            selected: $brands
                        )
                        FoodPackageFacetGroup(
                            title: L10n.foodPackageLabels,
                            options: labelOptions.map { FacetOption(value: $0.label, count: $0.count) },
                            query: facetQuery,
                            selected: $labels
                        )
                    }

                    FoodPackageExportSummary(
                        summary: summary,
                        isLoading: loadingSummary,
                        errorMessage: errorMessage
                    )
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button {
                        Task { await export() }
                    } label: {
                        if exporting {
                            ProgressView()
                        } else {
                            Text(L10n.foodPackageShare)
                        }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(!canExport || exporting)
                }
            }
            .navigationTitle(recipesOnly ? L10n.foodPackageShareRecipe : L10n.foodPackageExportTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.hidden, for: .navigationBar)
            .sheet(item: $exported) { archive in
                Group {
                    ShareSheet(url: archive.url)
                }
                .ledgerSheet()
            }
            .task(id: mode) {
                if mode == .filter { await loadFacets() }
            }
            .task(id: selection) {
                await refreshSummary()
            }
        }
    }

    private var canExport: Bool {
        guard let summary, selection != nil else { return false }
        return summary.foods + summary.recipes > 0 && !summary.overLimit
    }

    private func loadFacets() async {
        guard brandOptions.isEmpty, labelOptions.isEmpty else { return }
        do {
            let source = backend
            brandOptions = try await source.brandStats()
            labelOptions = try await source.labelStats()
        } catch {
            // Already reported by the API client; the lists just stay empty.
            errorMessage = error.localizedDescription
        }
    }

    private func refreshSummary() async {
        guard let selection else {
            summary = nil
            return
        }
        loadingSummary = true
        try? await Task.sleep(nanoseconds: 300_000_000)
        guard !Task.isCancelled else { return }
        do {
            summary = try await backend.summarize(selection)
        } catch {
            summary = nil
            errorMessage = FoodPackageErrorText.message(for: error, fallback: nil)
        }
        loadingSummary = false
    }

    private func export() async {
        guard let selection else { return }
        exporting = true
        defer { exporting = false }
        do {
            let package = try await backend.export(selection)
            let url = try FoodPackageShareFile.write(package)
            exported = ExportedArchive(url: url)
        } catch let error as FoodPackageError {
            errorMessage = FoodPackageErrorText.message(for: error)
        } catch {
            errorMessage = L10n.foodPackageExportFailed
            ErrorReporter.capture(error)
        }
    }
}

/// The package as a file the share sheet can send. The file carries the package's own
/// name (`Lasagne.bissbilanz`), because that is what WhatsApp, Mail and Messages show —
/// each export gets a fresh folder so two packages of the same name never collide.
enum FoodPackageShareFile {
    static func write(
        _ package: FoodPackageExport,
        root: URL = FileManager.default.temporaryDirectory
    ) throws -> URL {
        let base = root.appendingPathComponent("food-package-share", isDirectory: true)
        try? FileManager.default.removeItem(at: base)
        let folder = base.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let name = FoodPackageFilename.safeFileName(package.filename)
            ?? "\(FoodPackageFilename.genericBase(date: Date())).\(FoodPackageFormat.fileExtension)"
        let url = folder.appendingPathComponent(name)
        try package.data.write(to: url, options: .atomic)
        return url
    }
}

/// The export's scope (everything, a filter or the picked items) as underline
/// tabs, what an export is, and whether recipes come along.
private struct FoodPackageExportOptions: View {
    @Binding var mode: FoodPackageExportView.Mode
    @Binding var includeRecipes: Bool
    let modes: [FoodPackageExportView.Mode]
    let preselectedCount: Int
    let recipesOnly: Bool

    private func label(_ mode: FoodPackageExportView.Mode) -> String {
        switch mode {
        case .all: L10n.foodPackageModeAll
        case .filter: L10n.foodPackageModeFilter
        case .selected: L10n.foodPackageModeSelected(preselectedCount)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerUnderlineTabs(selection: $mode, tabs: modes) { label($0) }
                .accessibilityLabel(L10n.foodPackageMode)
            Text(L10n.foodPackageExportDescription)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 14)
            if !recipesOnly {
                Toggle(
                    mode == .all ? L10n.foodPackageIncludeRecipes : L10n.foodPackageIncludeRelatedRecipes,
                    isOn: $includeRecipes
                )
                .toggleStyle(LedgerToggleStyle())
                .ledgerType(.bodyDense)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .padding(.vertical, 6)
                .padding(.top, 8)
                .ledgerDivider()
            }
        }
    }
}

/// One filter facet (brands or labels): a ledger of choices with their food
/// counts, ticked when chosen.
private struct FoodPackageFacetGroup: View {
    let title: String
    let options: [FoodPackageExportView.FacetOption]
    let query: String
    @Binding var selected: Set<String>

    private var visible: [FoodPackageExportView.FacetOption] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? options : options.filter { $0.value.localizedCaseInsensitiveContains(trimmed) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) {
                if !selected.isEmpty {
                    LedgerSectionTotal("\(selected.count)")
                }
            }
            if options.isEmpty {
                LedgerFormNote(L10n.foodPackageFilterEmpty)
                    .padding(.top, 10)
            } else if visible.isEmpty {
                LedgerFormNote(L10n.foodPackageFilterNoMatch)
                    .padding(.top, 10)
            }
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(visible) { option in
                    FoodPackageFacetRow(option: option, isSelected: selected.contains(option.value)) {
                        if selected.contains(option.value) {
                            selected.remove(option.value)
                        } else {
                            selected.insert(option.value)
                        }
                    }
                }
            }
        }
    }
}

private struct FoodPackageFacetRow: View {
    let option: FoodPackageExportView.FacetOption
    let isSelected: Bool
    let onToggle: () -> Void

    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 19

    var body: some View {
        Button(action: onToggle) {
            HStack(spacing: 12) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: glyph, weight: .regular))
                    .foregroundStyle(isSelected ? Ledger.ink : Ledger.tertiary)
                    .accessibilityHidden(true)
                Text(option.value)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text("\(option.count)")
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.secondary)
            }
            .frame(minHeight: Ledger.Metric.touchTarget)
            .ledgerDivider()
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// What the package would hold: foods, recipes, photos and size as a ledger,
/// with the notes on added ingredients and the size limit.
private struct FoodPackageExportSummary: View {
    let summary: FoodPackageSummary?
    let isLoading: Bool
    let errorMessage: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ledgerPackageContents)
            if let errorMessage {
                LedgerFormNote(errorMessage, tint: Ledger.destructive)
                    .padding(.top, 10)
            }
            if isLoading, summary == nil {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
            } else if let summary, summary.foods + summary.recipes > 0 {
                LedgerRow(label: L10n.foods, value: "\(summary.foods)")
                LedgerRow(label: L10n.recipes, value: "\(summary.recipes)")
                LedgerRow(label: L10n.ledgerPackagePhotos, value: "\(summary.images)")
                LedgerRow(
                    label: L10n.ledgerPackageSize,
                    value: "~\(ByteCountFormatter.string(fromByteCount: Int64(summary.estimatedBytes), countStyle: .file))"
                )
                if summary.ingredientFoods > 0 {
                    LedgerFormNote(L10n.foodPackageIngredientsAdded(summary.ingredientFoods))
                        .padding(.top, 10)
                }
                if summary.overLimit {
                    LedgerFormNote(L10n.foodPackageTooLarge, tint: Ledger.destructive)
                        .padding(.top, 6)
                }
            } else {
                LedgerFormNote(L10n.foodPackageNothingSelected)
                    .padding(.top, 10)
            }
        }
    }
}
