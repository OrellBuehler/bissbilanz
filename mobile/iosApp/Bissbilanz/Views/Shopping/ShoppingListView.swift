import SwiftUI

/// The account's one shopping list: what to add, then the items by department,
/// the orders first.
struct ShoppingListView: View {
    @Environment(ShoppingRepository.self) private var repository
    @Environment(\.scenePhase) private var scenePhase
    /// Pushed (week screen, Settings) rather than a tab root: the native bar
    /// stays then, with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var newItem = ""
    @State private var editing: ShoppingItem?
    @State private var showCreate = false
    @State private var confirmsClear = false
    @State private var toastMessage: String?
    @FocusState private var addFieldFocused: Bool

    var body: some View {
        let items = repository.items()
        let sections = (try? MealPlanRules.groupShoppingItems(items)) ?? []
        return List {
            topRows(items: items, sections: sections)
            ForEach(sections) { section in
                departmentSection(section)
            }
        }
        .ledgerList()
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        .navigationTitle(L10n.shoppingTitle)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerNavigationBar(isRoot: !isPresented)
        .ledgerToolbarActions {
            if isPresented {
                actions(items: items, sections: sections)
            }
        }
        .refreshable { await Task { await refresh() }.value }
        .task { await refresh() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await refresh() }
            }
        }
        .sheet(item: $editing) { item in
            ShoppingItemSheet(item: item)
                .ledgerSheet()
        }
        .sheet(isPresented: $showCreate) {
            ShoppingCreateSheet(weekStart: MealPlanRepository.weekStart(DateFormatting.today), fromList: true) {
                toastMessage = L10n.shoppingCreated
            }
            .ledgerSheet()
        }
        .confirmationDialog(L10n.shoppingClearConfirm, isPresented: $confirmsClear, titleVisibility: .visible) {
            Button(L10n.shoppingClear, role: .destructive) { repository.clear() }
        }
        .toast(message: $toastMessage)
    }

    @ViewBuilder
    private func topRows(items: [ShoppingItem], sections: [ShoppingListSection]) -> some View {
        if !isPresented {
            LedgerScreenHeader(eyebrow: ShoppingText.range(of: items), title: L10n.shoppingTitle) {
                actions(items: items, sections: sections)
            }
            .ledgerBlockRow(top: 8)
        } else if let range = ShoppingText.range(of: items) {
            Text(range)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .ledgerBlockRow(top: 8)
        }
        LedgerFieldChrome(systemImage: "plus") {
            TextField(L10n.shoppingAdd, text: $newItem, prompt: ledgerPrompt(L10n.shoppingAdd))
                .focused($addFieldFocused)
                .submitLabel(.done)
                .onSubmit { add() }
        }
        .ledgerBlockRow(top: 16)
        if items.isEmpty {
            LedgerEmptyState(title: L10n.shoppingEmpty) {
                Button(L10n.shoppingCreateFromPlan) { showCreate = true }
                    .buttonStyle(.ledgerSecondary)
            }
            .ledgerBlockRow(top: 16)
        } else {
            HStack {
                Text(L10n.shoppingOpenCount(items.filter { !$0.checked }.count))
                Spacer(minLength: 8)
                Text(L10n.shoppingDoneCount(items.filter(\.checked).count))
            }
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .ledgerBlockRow(top: 10)
        }
    }

    private func departmentSection(_ section: ShoppingListSection) -> some View {
        let sorted = section.items.sorted {
            $0.name.localizedStandardCompare($1.name) == .orderedAscending
        }
        return Section {
            ForEach(sorted) { item in
                ShoppingItemRow(
                    item: item,
                    onToggle: { repository.setChecked(!item.checked, id: item.id) },
                    onEdit: { editing = item },
                    onStillHave: { stillHave(item) },
                    onDelete: { repository.delete(id: item.id) }
                )
                .ledgerListRow()
            }
        } header: {
            header(section)
        }
    }

    private func actions(items: [ShoppingItem], sections: [ShoppingListSection]) -> some View {
        HStack(spacing: 2) {
            ShareLink(item: ShoppingText.shareText(sections)) {
                LedgerIconGlyph(systemImage: "square.and.arrow.up")
            }
            .accessibilityLabel(L10n.shoppingShare)
            .disabled(!items.contains { !$0.checked })
            Menu {
                Button {
                    showCreate = true
                } label: {
                    Label(L10n.shoppingCreateFromPlan, systemImage: "calendar")
                }
                Button {
                    repository.removeDone()
                } label: {
                    Label(L10n.shoppingRemoveDone, systemImage: "checkmark.circle")
                }
                .disabled(!items.contains(where: \.checked))
                Button(role: .destructive) {
                    confirmsClear = true
                } label: {
                    Label(L10n.shoppingClear, systemImage: "trash")
                }
                .disabled(items.isEmpty)
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)
        }
    }

    private func header(_ section: ShoppingListSection) -> some View {
        LedgerSectionHeader(ShoppingText.sectionTitle(section.category)) {
            if ShoppingText.orderBrand(section.category) != nil {
                LedgerSectionAction(title: L10n.shoppingOrdered) {
                    for item in section.items where !item.checked {
                        repository.setChecked(true, id: item.id)
                    }
                }
            }
        }
        .padding(.top, 18)
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.ground)
        .listRowInsets(EdgeInsets())
    }

    private func add() {
        defer { addFieldFocused = true }
        do {
            guard let item = try MealPlanRules.ownShoppingItem(
                text: String(newItem.prefix(ShoppingText.maxNameLength)), id: UUID().uuidString.lowercased(),
                prefs: repository.prefs()
            ) else { return }
            repository.add(item)
            newItem = ""
        } catch {
            ErrorReporter.capture(error, context: ["operation": "ShoppingListView.add"])
        }
    }

    /// Not bought: remembered as at home, and the item goes.
    private func stillHave(_ item: ShoppingItem) {
        repository.setPref(ShoppingPrefSet(key: "name:\(item.key)", pantry: .some(true)))
        repository.delete(id: item.id)
    }

    private func refresh() async {
        do {
            try await repository.refresh()
        } catch {
            ErrorReporter.addBreadcrumb("Shopping list refresh failed", category: "sync", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }
}

/// The check box and name tick the item; the "…" and a long press hold the rest.
private struct ShoppingItemRow: View {
    let item: ShoppingItem
    let onToggle: () -> Void
    let onEdit: () -> Void
    let onStillHave: () -> Void
    let onDelete: () -> Void

    var body: some View {
        let amount = ShoppingText.amount(item)
        let caption = ShoppingText.caption(item)
        HStack(spacing: 8) {
            Button(action: onToggle) {
                HStack(spacing: 14) {
                    LedgerCheckbox(isOn: item.checked)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name)
                            .ledgerType(.body)
                            .foregroundStyle(item.checked ? Ledger.tertiary : Ledger.ink)
                            .strikethrough(item.checked)
                        if !caption.isEmpty {
                            Text(caption)
                                .ledgerType(.label)
                                .foregroundStyle(item.checked ? Ledger.tertiary : Ledger.secondary)
                                .lineLimit(2)
                        }
                    }
                    Spacer(minLength: 8)
                    Text(amount)
                        .ledgerType(.rowValue)
                        .foregroundStyle(item.checked ? Ledger.tertiary : Ledger.secondary)
                        .fixedSize()
                }
                .padding(.vertical, 8)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([item.name, amount, caption].filter { !$0.isEmpty }.joined(separator: ", "))
            .accessibilityValue(item.checked ? L10n.shoppingCheckedSpoken : L10n.shoppingOpenSpoken)
            .accessibilityAddTraits(.isButton)
            Menu {
                menuItems
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis", tint: Ledger.tertiary)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(L10n.shoppingRowActions)
            .padding(.trailing, -12)
        }
        .contextMenu { menuItems }
    }

    @ViewBuilder private var menuItems: some View {
        Button(action: onEdit) {
            Label(L10n.edit, systemImage: "pencil")
        }
        if item.fromPlan {
            Button(action: onStillHave) {
                Label(L10n.shoppingStillHave, systemImage: "house")
            }
        }
        Button(role: .destructive, action: onDelete) {
            Label(L10n.delete, systemImage: "trash")
        }
    }
}
