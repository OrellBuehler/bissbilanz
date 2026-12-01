import SwiftData
import SwiftUI

/// Identifies the queue row a sheet or dialog is about. Carries the row's `id`
/// rather than the model object: a discarded row is deleted from the store, and
/// reading a deleted SwiftData model while its sheet animates out would crash.
struct PendingSyncSelection: Identifiable {
    let id: UUID
}

extension PendingChangeLookup {
    /// Backs the lookup with the local store, so ids resolve to the names and
    /// cached records the user sees elsewhere in the app.
    @MainActor
    static func store(context: ModelContext, queued: [PendingSyncOperation]) -> PendingChangeLookup {
        let creates = queued
            .filter { $0.type == "create_food" || $0.type == "create_recipe" }
            .compactMap { $0.operation() }
        return PendingChangeLookup(
            food: { id in
                var descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate { $0.id == id })
                descriptor.fetchLimit = 1
                return (try? context.fetch(descriptor))?.first?.toFood()
            },
            recipe: { id in
                var descriptor = FetchDescriptor<LocalRecipe>(predicate: #Predicate { $0.id == id })
                descriptor.fetchLimit = 1
                return (try? context.fetch(descriptor))?.first?.toRecipe()
            },
            entry: { id in
                var descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.id == id })
                descriptor.fetchLimit = 1
                return (try? context.fetch(descriptor))?.first?.toEntry()
            },
            resolveId: { TempIdMap.resolved($0) },
            queuedNames: PendingChangeLookup.names(of: creates)
        )
    }
}

/// Full details of one queued change: what it is about, where it stands, the
/// values it carries (or which fields it changes) and retry / discard actions.
struct PendingChangeSheet: View {
    let rowId: UUID

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(SyncManager.self) private var syncManager
    @Query(sort: \PendingSyncOperation.seq) private var queued: [PendingSyncOperation]
    @State private var confirmingDiscard = false

    private var row: PendingSyncOperation? {
        queued.first { $0.id == rowId }
    }

    var body: some View {
        NavigationStack {
            Group {
                if let row {
                    content(for: row)
                } else {
                    Color.clear
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .onChange(of: row == nil) { _, gone in
                if gone { dismiss() }
            }
        }
        .ledgerSheetBackground()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder
    private func content(for row: PendingSyncOperation) -> some View {
        let lookup = PendingChangeLookup.store(context: modelContext, queued: queued)
        let details = PendingChangeDescriber.details(
            type: row.type, operation: row.operation(), lookup: lookup,
            before: PendingChangeSnapshots.lookup(rowId: row.id)
        )
        let parked = row.failedAt != nil
        List {
            LedgerScreenHeader(eyebrow: L10n.pendingChanges, title: L10n.pendingDetailsTitle) {
                Button(L10n.done) { dismiss() }
                    .buttonStyle(.ledgerQuiet)
            }
            .padding(.bottom, 10)
            .ledgerBlockRow(top: 20)
            PendingChangeHeader(summary: details.summary, type: row.type, parked: parked)
                .ledgerBlockRow(top: 18)
            PendingChangeStatusRows(row: row, parked: parked)
            ForEach(details.sections) { section in
                PendingChangeSectionRows(section: section)
            }
            if !details.notes.isEmpty {
                ForEach(details.notes, id: \.self) { note in
                    Text(note)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .ledgerBlockRow(top: 10)
                }
            }
            Color.clear
                .frame(height: 16)
                .ledgerBlockRow(top: 0)
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 0)
        .safeAreaInset(edge: .bottom) {
            LedgerBottomBar {
                if parked {
                    Button(L10n.discard, role: .destructive) {
                        confirmingDiscard = true
                    }
                    .buttonStyle(.ledgerSecondaryWide)
                    .controlSize(.large)
                }
                Button(parked ? L10n.retry : L10n.retryNow) {
                    if parked {
                        syncManager.retryParked(row)
                    } else {
                        syncManager.retryNow()
                    }
                    dismiss()
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
                .disabled(!parked && syncManager.isSyncing)
            }
        }
        .confirmationDialog(
            L10n.pendingDiscardTitle,
            isPresented: $confirmingDiscard,
            titleVisibility: .visible
        ) {
            Button(L10n.discard, role: .destructive) {
                dismiss()
                syncManager.discardParked(row)
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(details.discardMessage(dependents: syncManager.dependentCount(of: row)))
        }
    }
}

/// What the change is about, its kind's glyph in the destructive tone when
/// the server rejected it.
private struct PendingChangeHeader: View {
    let summary: PendingChangeSummary
    let type: String
    let parked: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: PendingChangeDescriber.icon(forType: type))
                .font(.ledger(.title3))
                .foregroundStyle(parked ? Ledger.destructive : Ledger.ink)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(summary.primary)
                    .ledgerType(.bodyStrong)
                    .foregroundStyle(Ledger.ink)
                if let secondary = summary.secondary {
                    Text(secondary)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.secondary)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Where the change stands: status, when it was made and edited, retries,
/// rejection or next attempt, and the server's reason.
private struct PendingChangeStatusRows: View {
    let row: PendingSyncOperation
    let parked: Bool

    private var statusText: String {
        if parked { return L10n.pendingDetailRejected }
        return row.retryCount > 0 ? L10n.pendingDetailRetrying : L10n.syncWaiting
    }

    private static func stamp(_ date: Date) -> String {
        date.formatted(date: .abbreviated, time: .shortened)
    }

    var body: some View {
        LedgerSectionHeader(L10n.pendingDetailStatus) {
            LedgerSectionStatus(text: statusText, tint: parked ? Ledger.destructive : Ledger.secondary)
        }
        .ledgerBlockRow(top: 24)
        LedgerRow(label: L10n.pendingDetailCreated, value: Self.stamp(row.createdAt))
            .ledgerBlockRow(top: 0)
        if let edited = DateFormatting.isoDateTime(from: row.clientEditedAt),
           abs(edited.timeIntervalSince(row.createdAt)) > 1
        {
            LedgerRow(label: L10n.pendingDetailEdited, value: Self.stamp(edited))
                .ledgerBlockRow(top: 0)
        }
        if row.retryCount > 0 {
            LedgerRow(label: L10n.pendingDetailRetries, value: "\(row.retryCount)")
                .ledgerBlockRow(top: 0)
        }
        if let failedAt = row.failedAt {
            LedgerRow(
                label: L10n.pendingDetailRejectedOn,
                value: Self.stamp(failedAt),
                valueColor: Ledger.destructive
            )
            .ledgerBlockRow(top: 0)
        } else if row.nextAttemptAt > Date() {
            LedgerRow(label: L10n.pendingDetailNextAttempt, value: Self.stamp(row.nextAttemptAt))
                .ledgerBlockRow(top: 0)
        }
        if let reason = row.failureReason {
            VStack(alignment: .leading, spacing: 4) {
                Text(L10n.pendingDetailReason)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                Text(reason)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .ledgerDivider()
            .ledgerBlockRow(top: 0)
        }
    }
}

/// One section of the change's values: a header when it has a title, then a
/// row per field.
private struct PendingChangeSectionRows: View {
    let section: PendingChangeSection

    var body: some View {
        if let title = section.title {
            LedgerSectionHeader(title)
                .ledgerBlockRow(top: 24)
        } else {
            Rectangle()
                .fill(Ledger.ink)
                .frame(height: Ledger.Metric.rule)
                .ledgerBlockRow(top: 24)
        }
        ForEach(Array(section.fields.enumerated()), id: \.offset) { _, field in
            PendingChangeFieldRow(field: field)
                .ledgerBlockRow(top: 0)
        }
    }
}

/// One label/value row; shows old → new when the value was compared to a record.
private struct PendingChangeFieldRow: View {
    let field: PendingChangeField

    var body: some View {
        Group {
            if let oldValue = field.oldValue, oldValue != field.value {
                VStack(alignment: .leading, spacing: 4) {
                    Text(field.label)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(oldValue)
                            .strikethrough(color: Ledger.secondary)
                            .foregroundStyle(Ledger.secondary)
                        Image(systemName: "arrow.right")
                            .font(.ledger(.caption))
                            .foregroundStyle(Ledger.secondary)
                            .accessibilityHidden(true)
                        Text(field.value)
                            .foregroundStyle(Ledger.ink)
                    }
                    .ledgerType(.bodyDense)
                }
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .ledgerDivider()
                .accessibilityElement(children: .combine)
            } else if field.value.contains("\n") {
                VStack(alignment: .leading, spacing: 4) {
                    Text(field.label)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                    Text(field.value)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                }
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .ledgerDivider()
                .accessibilityElement(children: .combine)
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(field.label)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                    Spacer(minLength: 12)
                    Text(field.value)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.secondary)
                        .multilineTextAlignment(.trailing)
                }
                .padding(.vertical, 8)
                .frame(minHeight: Ledger.Metric.rowHeight)
                .ledgerDivider()
                .accessibilityElement(children: .combine)
            }
        }
    }
}
