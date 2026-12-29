import SwiftUI

/// Name, day, times and notes of a workout of the past, and the way to delete it. A new one is
/// entered here too and gets its exercises on its own screen afterwards.
struct WorkoutDetailsSheet: View {
    private static let longestName = 100
    /// What a new workout starts with: the hour until now.
    private static let usualLength: TimeInterval = 60 * 60

    private let session: TrainingSession
    private let isNew: Bool
    /// Runs with the id once a new workout is stored.
    private let onEntered: (String) -> Void
    /// Runs when the workout is deleted.
    private let onDeleted: () -> Void

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var notes: String?
    @State private var day: Date
    @State private var start: Date
    @State private var end: Date
    @State private var asksToDelete = false

    init(session: TrainingSession, onDeleted: @escaping () -> Void) {
        self.init(session, isNew: false, onEntered: { _ in }, onDeleted: onDeleted)
    }

    init(entering onEntered: @escaping (String) -> Void) {
        let now = AppClock.now
        let start = now.addingTimeInterval(-Self.usualLength)
        let session = TrainingSession.past(
            date: DateFormatting.isoString(from: start),
            startedAt: WorkoutInstant.string(start),
            endedAt: WorkoutInstant.string(now)
        )
        self.init(session, isNew: true, onEntered: onEntered, onDeleted: {})
    }

    private init(
        _ session: TrainingSession, isNew: Bool, onEntered: @escaping (String) -> Void, onDeleted: @escaping () -> Void
    ) {
        self.session = session
        self.isNew = isNew
        self.onEntered = onEntered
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
                    Button(isNew ? L10n.trainingContinue : L10n.trainingSave, action: save)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .disabled(times == nil)
                        .accessibilityIdentifier("training.saveDetails")
                }
            }
        }
        .onChange(of: start) { before, after in
            // A new workout keeps its length while its start is chosen.
            if isNew { end = end.addingTimeInterval(after.timeIntervalSince(before)) }
        }
        .confirmsDeletingWorkout(isPresented: $asksToDelete, onDelete: delete)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private var header: some View {
        LedgerScreenHeader(title: isNew ? L10n.trainingEnterPast : L10n.trainingEdit) {
            if !isNew {
                LedgerIconButton(systemImage: "trash", accessibilityLabel: L10n.trainingDelete) { asksToDelete = true }
            }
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
        if isNew { edited.doc.bodyWeightKg = trainingRepository.bodyWeight(on: edited.date) }
        trainingRepository.save(TrainingResults.applied(to: edited))
        if isNew { onEntered(edited.id) }
        dismiss()
    }

    private func delete() {
        onDeleted()
        trainingRepository.deleteSession(id: session.id)
        dismiss()
    }
}
