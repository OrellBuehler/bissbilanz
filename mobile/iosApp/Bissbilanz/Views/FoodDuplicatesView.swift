import SwiftUI

/// Server-computed candidate groups for foods that may be the same product —
/// same barcode, same normalized name+brand, or a similar name with
/// near-identical per-serving macros (`GET /api/foods/duplicates`). Reached
/// from the Foods tab; resolving a group opens `FoodMergeSheet` to pick the
/// keeper and review what the merge keeps. Online-only, like the fetch itself:
/// `FoodRepository.fetchDuplicates`/`mergeFoods` both require an account.
struct FoodDuplicatesView: View {
    @Environment(FoodRepository.self) private var foodRepository

    @State private var groups: [FoodDuplicateGroup] = []
    @State private var isLoading = true
    @State private var error: Error?
    /// The group being reviewed in `FoodMergeSheet`, with its full foods.
    @State private var mergeCandidates: FoodMergeCandidates?
    /// The group whose foods are being fetched before the sheet can open.
    @State private var loadingGroupId: String?
    @State private var errorMessage: String?
    @State private var toastMessage: String?

    var body: some View {
        Group {
            if isLoading {
                LoadingView()
            } else if let error {
                ErrorView(error: error) { Task { await loadDuplicates() } }
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 28) {
                        if groups.isEmpty {
                            LedgerEmptyState(title: L10n.foodsDuplicatesTitle, message: L10n.foodsDuplicatesEmpty)
                        } else {
                            Text(L10n.foodsDuplicatesDescription)
                                .ledgerType(.bodyDense)
                                .foregroundStyle(Ledger.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            ForEach(groups) { group in
                                FoodDuplicateGroupView(
                                    title: reasonText(group.reason),
                                    group: group,
                                    isLoading: loadingGroupId == group.id,
                                    isDisabled: loadingGroupId != nil
                                ) {
                                    Task { await openMerge(group) }
                                }
                            }
                        }
                    }
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .padding(.top, 12)
                    .padding(.bottom, 24)
                }
            }
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.foodsDuplicatesTitle)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await loadDuplicates() }
        .task { await loadDuplicates() }
        .toast(message: $toastMessage)
        .sheet(item: $mergeCandidates) { candidates in
            Group {
                FoodMergeSheet(candidates: candidates) { _ in
                    toastMessage = L10n.foodsMergeSuccess
                    Task { await loadDuplicates() }
                }
            }
            .ledgerSheet()
        }
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    private func reasonText(_ reason: FoodDuplicateReason) -> String {
        switch reason {
        case .barcode: L10n.foodsDuplicatesReasonBarcode
        case .nameBrand: L10n.foodsDuplicatesReasonNameBrand
        case .similar: L10n.foodsDuplicatesReasonSimilar
        }
    }

    private func loadDuplicates() async {
        isLoading = groups.isEmpty
        error = nil
        do {
            groups = try await foodRepository.fetchDuplicates()
        } catch {
            if groups.isEmpty { self.error = error }
        }
        isLoading = false
    }

    /// Opens the merge review with the group's full foods — the local copy
    /// when there is one, otherwise fetched from the server first.
    private func openMerge(_ group: FoodDuplicateGroup) async {
        guard loadingGroupId == nil else { return }
        loadingGroupId = group.id
        defer { loadingGroupId = nil }
        var foods: [Food] = []
        for candidate in group.foods {
            if foodRepository.food(id: candidate.id) == nil {
                do {
                    try await foodRepository.refreshFood(id: candidate.id)
                } catch {
                    ErrorReporter.captureWarning(
                        "Duplicate merge candidate fetch failed",
                        context: ["reason": ErrorReporter.reason(for: error)]
                    )
                }
            }
            if let food = foodRepository.food(id: candidate.id) {
                foods.append(food)
            }
        }
        guard foods.count == group.foods.count else {
            errorMessage = L10n.foodMergeLoadFailed
            return
        }
        mergeCandidates = FoodMergeCandidates(foods: foods)
    }
}

/// One candidate group as a ledger: why the foods look alike as the header
/// (with the count), a two-line row per food, and the outlined "Resolve"
/// that opens the merge review.
private struct FoodDuplicateGroupView: View {
    let title: String
    let group: FoodDuplicateGroup
    let isLoading: Bool
    let isDisabled: Bool
    let onResolve: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) {
                LedgerSectionTotal("\(group.foods.count)")
            }
            ForEach(group.foods) { food in
                VStack(alignment: .leading, spacing: 3) {
                    Text(food.name)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                    if let brand = food.brand, !brand.isEmpty {
                        Text(brand)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: Ledger.Metric.rowHeight, alignment: .leading)
                .ledgerDivider()
                .accessibilityElement(children: .combine)
            }
            Button(action: onResolve) {
                HStack(spacing: 8) {
                    if isLoading {
                        ProgressView()
                    }
                    Label(L10n.foodsDuplicatesResolve, systemImage: "arrow.triangle.merge")
                }
            }
            .buttonStyle(.ledgerSecondary)
            .disabled(isDisabled)
            .padding(.top, 14)
        }
    }
}
