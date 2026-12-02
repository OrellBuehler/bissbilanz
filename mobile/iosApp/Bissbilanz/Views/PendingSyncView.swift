import SwiftData
import SwiftUI

/// Shows the offline sync queue — every local change still waiting to upload —
/// with what each one is about, its retry status, plus a manual retry. Tapping
/// a row opens its full details. Reached from the "N changes waiting to sync"
/// row in Settings.
///
/// Reads the queue with `@Query` (the same `mainContext` the `SyncManager`
/// writes to), so it updates live as ops drain or new ones are enqueued.
struct PendingSyncView: View {
    @Environment(SyncManager.self) private var syncManager
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \PendingSyncOperation.seq) private var queued: [PendingSyncOperation]
    @State private var selected: PendingSyncSelection?
    @State private var discardTarget: PendingSyncSelection?

    private var pending: [PendingSyncOperation] {
        queued.filter { $0.failedAt == nil }
    }

    private var parked: [PendingSyncOperation] {
        queued.filter { $0.failedAt != nil }
    }

    var body: some View {
        let lookup = PendingChangeLookup.store(context: modelContext, queued: queued)
        let befores = PendingChangeSnapshots.all()
        List {
            if queued.isEmpty {
                LedgerEmptyState(title: L10n.pendingChangesEmpty, message: L10n.pendingChangesEmptyDetail)
                    .ledgerBlockRow(top: 12)
            } else {
                if let syncError = syncManager.errors.last {
                    PendingSyncErrorLine(text: syncError)
                        .ledgerBlockRow(top: 12)
                }
                if !parked.isEmpty {
                    LedgerSectionHeader(L10n.pendingChangesParkedTitle) {
                        LedgerSectionTotal("\(parked.count)")
                    }
                    .ledgerBlockRow()
                    ForEach(parked) { row in
                        PendingSyncRow(row: row, lookup: lookup, before: befores[row.id.uuidString]) {
                            selected = PendingSyncSelection(id: row.id)
                        }
                        .ledgerListRow()
                        .ledgerGroupEnd(row.id == parked.last?.id)
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            Button(role: .destructive) {
                                discardTarget = PendingSyncSelection(id: row.id)
                            } label: {
                                Label(L10n.discard, systemImage: "trash")
                            }
                            Button {
                                syncManager.retryParked(row)
                            } label: {
                                Label(L10n.retry, systemImage: "arrow.clockwise")
                            }
                            .tint(Ledger.accent)
                        }
                    }
                    Text(L10n.pendingChangesParkedDetail)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .ledgerBlockRow(top: 10)
                }
                if !pending.isEmpty {
                    LedgerSectionHeader(L10n.syncWaiting) {
                        LedgerSectionTotal("\(pending.count)")
                    }
                    .ledgerBlockRow()
                    ForEach(pending) { row in
                        PendingSyncRow(row: row, lookup: lookup, before: befores[row.id.uuidString]) {
                            selected = PendingSyncSelection(id: row.id)
                        }
                        .ledgerListRow()
                        .ledgerGroupEnd(row.id == pending.last?.id)
                    }
                }
            }
            Color.clear
                .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 0)
        .navigationTitle(L10n.pendingChanges)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            if !pending.isEmpty {
                LedgerIconButton(systemImage: "arrow.clockwise", accessibilityLabel: L10n.retryNow) {
                    syncManager.retryNow()
                }
                .disabled(syncManager.isSyncing)
            }
        }
        .sheet(item: $selected) { selection in
            PendingChangeSheet(rowId: selection.id)
                .ledgerSheet()
        }
        .confirmationDialog(
            L10n.pendingDiscardTitle,
            isPresented: Binding(
                get: { discardTarget != nil },
                set: { if !$0 { discardTarget = nil } }
            ),
            titleVisibility: .visible,
            presenting: discardTarget
        ) { target in
            Button(L10n.discard, role: .destructive) {
                if let row = queued.first(where: { $0.id == target.id }) {
                    syncManager.discardParked(row)
                }
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: { target in
            Text(discardMessage(for: target, lookup: lookup, befores: befores))
        }
    }

    private func discardMessage(
        for target: PendingSyncSelection,
        lookup: PendingChangeLookup,
        befores: [String: PendingChangeBefore]
    ) -> String {
        guard let row = queued.first(where: { $0.id == target.id }) else { return "" }
        return PendingChangeDescriber.details(
            type: row.type, operation: row.operation(), lookup: lookup, before: befores[row.id.uuidString]
        )
        .discardMessage(dependents: syncManager.dependentCount(of: row))
    }
}

/// The last sync error in the destructive tone, a warning glyph before it.
private struct PendingSyncErrorLine: View {
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "exclamationmark.triangle")
                .font(.ledger(.footnote, weight: .semibold))
                .foregroundStyle(Ledger.destructive)
                .accessibilityHidden(true)
            Text(text)
                .ledgerType(.label)
                .foregroundStyle(Ledger.destructive)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One queued change: what it is about on the first line, its operation and
/// key values on the second. A change the server permanently rejected is kept
/// in the store (never deleted by the drain) with the reason, and the user
/// decides whether to retry or discard it from its details.
private struct PendingSyncRow: View {
    let row: PendingSyncOperation
    let lookup: PendingChangeLookup
    let before: PendingChangeBefore?
    let onSelect: () -> Void

    @ScaledMetric(relativeTo: .subheadline) private var iconWidth: CGFloat = 22

    private var isParked: Bool {
        row.failedAt != nil
    }

    var body: some View {
        let summary = PendingChangeDescriber.summary(
            type: row.type, operation: row.operation(), lookup: lookup, before: before
        )
        Button(action: onSelect) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: PendingChangeDescriber.icon(forType: row.type))
                    .font(.ledger(.subheadline))
                    .foregroundStyle(isParked ? Ledger.destructive : Ledger.secondary)
                    .frame(width: iconWidth)
                    .padding(.top, 1)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(summary.primary)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if let secondary = summary.secondary {
                        Text(secondary)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(2)
                    }
                    if isParked {
                        if let reason = row.failureReason {
                            Text(L10n.syncParkedReason(reason))
                                .ledgerType(.label)
                                .foregroundStyle(Ledger.destructive)
                                .lineLimit(2)
                        }
                    } else {
                        Text(row.createdAt, format: .relative(presentation: .named))
                            .ledgerType(.meta)
                            .foregroundStyle(Ledger.tertiary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !isParked {
                    PendingSyncStatus(retryCount: row.retryCount)
                }
                Image(systemName: "chevron.right")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .padding(.top, 3)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
    }
}

private struct PendingSyncStatus: View {
    let retryCount: Int

    var body: some View {
        if retryCount > 0 {
            Text(L10n.syncRetryStatus(retryCount))
                .ledgerType(.meta)
                .foregroundStyle(Ledger.warning)
        } else {
            Text(L10n.syncWaiting)
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
        }
    }
}
