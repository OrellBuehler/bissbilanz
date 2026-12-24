import SwiftUI

/// Name, day, times and notes of a workout of the past, and the way to delete it.
struct WorkoutDetailsSheet: View {
    private static let longestName = 100

    let session: TrainingSession
    /// Runs when the workout is deleted.
    let onDeleted: () -> Void

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var notes: String?
    @State private var day: Date
    @State private var start: Date
    @State private var end: Date
    @State private var asksToDelete = false

    init(session: TrainingSession, onDeleted: @escaping () -> Void) {
        self.session = session
        self.onDeleted = onDeleted
        _name = State(initialValue: session.doc.name ?? "")
        _notes = State(initialValue: session.doc.notes)
        _day = State(initialValue: DateFormatting.date(from: session.date) ?? AppClock.now)
        _start = State(initialValue: WorkoutInstant.date(session.startedAt))
        _end = State(initialValue: WorkoutInstant.date(session.endedAt ?? session.suggestedEnd))
    }

    private var times: (startedAt: String, endedAt: String)? {
        WorkoutTimes.resolve(session, day: day, start: start, end: end)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
                    header
                    LedgerLabeledField(L10n.trainingName) {
                        TextField(L10n.trainingName, text: $name)
                            .submitLabel(.done)
                    }
                    timeRows
                    WorkoutNotes(notes: notes) { notes = $0 }
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.trainingSave, action: save)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .disabled(times == nil)
                }
            }
        }
        .confirmsDeletingWorkout(isPresented: $asksToDelete, onDelete: delete)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private var header: some View {
        LedgerScreenHeader(title: L10n.trainingEdit) {
            LedgerIconButton(systemImage: "trash", accessibilityLabel: L10n.trainingDelete) { asksToDelete = true }
            Button(L10n.close) { dismiss() }
                .buttonStyle(.ledgerQuiet)
        }
    }

    private var timeRows: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerDateRow(
                L10n.trainingDate,
                selection: $day,
                in: DateFormatting.entryDateRange.lowerBound ... max(AppClock.now, day)
            )
            LedgerTimeRow(L10n.trainingStartTime, selection: $start)
            LedgerTimeRow(L10n.trainingEndTime, selection: $end)
            if times == nil {
                LedgerFormNote(L10n.trainingInvalidRange, tint: Ledger.destructive)
                    .padding(.top, 8)
            }
        }
    }

    private func save() {
        guard let times else { return }
        let kept = name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.longestName)
        var edited = session
        edited.date = DateFormatting.isoString(from: day)
        edited.startedAt = times.startedAt
        edited.endedAt = times.endedAt
        edited.doc.rev += 1
        edited.doc.name = kept.isEmpty ? nil : String(kept)
        edited.doc.notes = notes
        trainingRepository.save(TrainingResults.applied(to: edited))
        dismiss()
    }

    private func delete() {
        onDeleted()
        trainingRepository.deleteSession(id: session.id)
        dismiss()
    }
}
