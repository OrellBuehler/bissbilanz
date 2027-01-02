import SwiftUI

/// Every exercise of the running workout: tap to do it next, drag to reorder, the menu for the
/// rest.
struct WorkoutExercisesSheet: View {
    let items: [TrainingItem]
    let library: TrainingLibrary
    let currentItemId: String?
    let onEvent: (WorkoutEvent) -> Void
    let onAdd: () -> Void
    let onSwap: (String) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                LedgerScreenHeader(title: L10n.trainingAllExercises) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .ledgerBlockRow(top: 14, bottom: 8)
                .moveDisabled(true)
                ForEach(items) { item in
                    WorkoutExerciseLine(
                        item: item,
                        items: items,
                        name: library.name(of: item),
                        isCurrent: item.id == currentItemId,
                        onPick: {
                            onEvent(.pick(itemId: item.id))
                            dismiss()
                        },
                        onEvent: onEvent,
                        onSwap: onSwap
                    )
                    .ledgerListRow()
                }
                .onMove(perform: move)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 1)
            // Always active: the drag handles are the point of this list.
            .environment(\.editMode, .constant(.active))
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.trainingAddExercise, action: onAdd)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    /// `destination` counts with the moved row still in its old place.
    private func move(from source: IndexSet, to destination: Int) {
        guard let from = source.first, items.indices.contains(from) else { return }
        onEvent(.moveItem(itemId: items[from].id, toIndex: destination > from ? destination - 1 : destination))
    }
}

private struct WorkoutExerciseLine: View {
    let item: TrainingItem
    let items: [TrainingItem]
    let name: String
    let isCurrent: Bool
    let onPick: () -> Void
    let onEvent: (WorkoutEvent) -> Void
    let onSwap: (String) -> Void

    private var progress: String {
        let closed = item.sets.count { !$0.isOpen }
        let text = closed == 0 ? L10n.trainingSetCount(item.sets.count) : "\(closed) / \(item.sets.count)"
        return item.group == nil ? text : "\(text) · \(L10n.trainingSuperset)"
    }

    var body: some View {
        HStack(spacing: 12) {
            if item.group != nil {
                Rectangle()
                    .fill(Ledger.ink)
                    .frame(width: 2)
                    .accessibilityHidden(true)
            }
            // Borderless so the row keeps its taps while the list is in edit mode.
            Button(action: onPick) {
                TrainingRow(
                    title: name,
                    subtitle: progress,
                    titleType: isCurrent ? .bodyStrong : .body,
                    titleColor: item.hasOpen ? Ledger.ink : Ledger.secondary,
                    divider: false
                )
            }
            .buttonStyle(.borderless)
            .disabled(!item.hasOpen)
            Menu {
                WorkoutExerciseMenu(item: item, items: items, onEvent: onEvent, onSwap: onSwap)
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis", tint: Ledger.secondary)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("\(L10n.more): \(name)")
        }
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
    }
}

private struct WorkoutExerciseMenu: View {
    let item: TrainingItem
    let items: [TrainingItem]
    let onEvent: (WorkoutEvent) -> Void
    let onSwap: (String) -> Void

    private var next: TrainingItem? {
        items.drop { $0.id != item.id }.dropFirst().first
    }

    private func canPair(with next: TrainingItem) -> Bool {
        item.mode != TrainingValue.Mode.cardio && next.mode != TrainingValue.Mode.cardio
    }

    var body: some View {
        if item.hasOpen {
            Button(L10n.trainingSwap) { onSwap(item.id) }
            Button(L10n.trainingSkipExercise) { onEvent(.skipItem(itemId: item.id)) }
        }
        if item.group != nil {
            Button(L10n.trainingLeaveSuperset, action: leaveSuperset)
        } else if let next, canPair(with: next) {
            Button(L10n.trainingSupersetWithNext) { pair(with: next) }
        }
        Button(L10n.trainingRemoveExercise, role: .destructive) { onEvent(.removeItem(itemId: item.id)) }
    }

    private func pair(with next: TrainingItem) {
        let group = next.group ?? TrainingValue.newId()
        onEvent(.setGroup(itemId: item.id, group: group))
        onEvent(.setGroup(itemId: next.id, group: group))
    }

    private func leaveSuperset() {
        let others = items.filter { $0.group == item.group && $0.id != item.id }
        onEvent(.setGroup(itemId: item.id, group: nil))
        // A superset of one is none.
        if others.count == 1 { onEvent(.setGroup(itemId: others[0].id, group: nil)) }
    }
}
