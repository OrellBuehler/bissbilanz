import SwiftUI

/// A run or a ride logged by hand, or `session` changed. A new one starts with the activity and
/// the minutes of the last one and ended just now, so the usual run needs one more tap.
struct CardioSheet: View {
    private static let otherActivity = "other"
    private static let firstActivity = "running"
    private static let longestKm = 1000.0

    let library: TrainingLibrary
    let session: TrainingSession?
    /// Runs after the workout is gone.
    let onDeleted: () -> Void

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(\.dismiss) private var dismiss
    @State private var form: CardioForm
    @State private var bodyWeightKg: Double?
    @State private var netKcal: Int?
    @State private var areMinutesMissing = false
    @State private var asksToDelete = false
    @State private var logsWeight = false

    init(
        library: TrainingLibrary,
        session: TrainingSession? = nil,
        last: TrainingSession? = nil,
        onDeleted: @escaping () -> Void = {}
    ) {
        self.library = library
        self.session = session
        self.onDeleted = onDeleted
        let from = session ?? last
        _form = State(initialValue: CardioForm(
            activity: from?.doc.activity ?? Self.firstActivity,
            minutes: from?.durationMinutes,
            km: session?.doc.distanceM.map { $0 / 1000 },
            effort: session?.doc.workoutEffort.map { library.catalog.rules.intensity(ofRating: $0) },
            day: session.map { DateFormatting.date(from: $0.date) ?? AppClock.now } ?? AppClock.now,
            time: session.map { WorkoutInstant.date($0.startedAt) }
        ))
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    header
                    VStack(alignment: .leading, spacing: 0) {
                        activityRow
                        CardioNumbers(
                            form: $form, hasDistance: hasDistance, areMinutesMissing: areMinutesMissing
                        )
                        CardioEffort(effort: $form.effort)
                        LedgerDateRow(L10n.trainingDate, selection: $form.day, in: days)
                        LedgerTimeRow(L10n.trainingStartedAt, selection: $form.startedAt)
                        CardioCalories(
                            netKcal: netKcal,
                            lacksWeight: form.isTimed && bodyWeightKg == nil,
                            onLogWeight: { logsWeight = true }
                        )
                    }
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(session == nil ? L10n.trainingLog : L10n.trainingSave, action: save)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .accessibilityIdentifier("training.saveCardio")
                }
            }
        }
        .onChange(of: form.isoDay, initial: true) { loadWeight() }
        .onChange(of: form) { _, form in
            if form.isTimed { areMinutesMissing = false }
            estimate()
        }
        .sheet(isPresented: $logsWeight, onDismiss: loadWeight) {
            AddWeightSheet {}
                .ledgerSheet()
        }
        .confirmsDeletingWorkout(isPresented: $asksToDelete, onDelete: delete)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private var header: some View {
        LedgerScreenHeader(title: session == nil ? L10n.trainingLogCardio : L10n.trainingCardioEdit) {
            if session != nil {
                LedgerIconButton(systemImage: "trash", accessibilityLabel: L10n.trainingDelete) { asksToDelete = true }
            }
            Button(L10n.close) { dismiss() }
                .buttonStyle(.ledgerQuiet)
        }
    }

    private var activityRow: some View {
        LedgerChoiceRow(
            L10n.trainingActivity,
            selection: $form.activity,
            options: activities,
            title: { library.name(of: $0, fallback: $0) }
        )
    }

    /// By name, "other" last.
    private var activities: [String] {
        library.activities.sorted { first, second in
            if first.id == Self.otherActivity { return false }
            if second.id == Self.otherActivity { return true }
            return first.info.name.localizedStandardCompare(second.info.name) == .orderedAscending
        }
        .map(\.id)
    }

    private var hasDistance: Bool {
        library.catalog.activityById[form.activity]?.distance ?? false
    }

    private var days: ClosedRange<Date> {
        DateFormatting.entryDateRange.lowerBound ... max(AppClock.now, form.day)
    }

    // MARK: - Result

    private func loadWeight() {
        let known = session.flatMap { $0.date == form.isoDay ? $0.doc.bodyWeightKg : nil }
        bodyWeightKg = known ?? trainingRepository.bodyWeight(on: form.isoDay)
        estimate()
    }

    private func estimate() {
        netKcal = result?.netKcal
    }

    /// The workout as the form describes it; nil without minutes.
    private var result: TrainingSession? {
        guard let minutes = form.minutes, form.isTimed else { return nil }
        let entry = TrainingCardioEntry(
            id: session?.id ?? TrainingValue.newId(),
            activity: form.activity,
            date: form.startDay,
            startedAt: startedAt,
            minutes: minutes,
            distanceM: distanceM,
            workoutEffort: rating,
            bodyWeightKg: bodyWeightKg,
            notes: session?.doc.notes
        )
        return TrainingResults.applied(to: entry.session(changing: session))
    }

    private var distanceM: Double? {
        guard hasDistance, let km = form.km, km > 0 else { return nil }
        return (min(km, Self.longestKm) * 1000).rounded()
    }

    /// Untouched, the start keeps its seconds.
    private var startedAt: String {
        let start = form.startedAt
        if let session, form.isoDay == session.date {
            let stored = WorkoutInstant.date(session.startedAt)
            if DateFormatting.clockTime(from: start) == DateFormatting.clockTime(from: stored) {
                return session.startedAt
            }
        }
        return WorkoutInstant.string(start)
    }

    /// The exact rating stays while the same button is chosen.
    private var rating: Double? {
        let rules = library.catalog.rules
        guard let effort = form.effort else { return nil }
        if let stored = session?.doc.workoutEffort, rules.intensity(ofRating: stored) == effort { return stored }
        return rules.cardio.ratings[effort.rawValue]
    }

    private func save() {
        guard let result else {
            areMinutesMissing = true
            return
        }
        trainingRepository.save(result)
        dismiss()
    }

    private func delete() {
        guard let session else { return }
        onDeleted()
        trainingRepository.deleteSession(id: session.id)
        dismiss()
    }
}

/// What the form holds.
struct CardioForm: Equatable {
    var activity: String
    var minutes: Int?
    var km: Double?
    var effort: TrainingIntensity?
    var day: Date
    /// nil until chosen: the workout then ended just now, or was at noon of another day.
    var time: Date?

    var isoDay: String {
        DateFormatting.isoString(from: day)
    }

    /// The day of the workout. Ended just now, it may have started before midnight.
    var startDay: String {
        time == nil && isoDay == DateFormatting.today ? DateFormatting.isoString(from: startedAt) : isoDay
    }

    var isTimed: Bool {
        (minutes ?? 0) > 0
    }

    var startedAt: Date {
        get {
            if let time {
                let clock = Calendar.current.dateComponents([.hour, .minute], from: time)
                return DateFormatting.replacingClock(of: day, hour: clock.hour, minute: clock.minute)
            }
            if isoDay == DateFormatting.today {
                return AppClock.now.addingTimeInterval(-Double(minutes ?? 0) * 60)
            }
            return DateFormatting.replacingClock(of: day, hour: 12, minute: 0)
        }
        set { time = newValue }
    }
}

private struct CardioNumbers: View {
    @Binding var form: CardioForm
    let hasDistance: Bool
    let areMinutesMissing: Bool

    var body: some View {
        TrainingNumberRow(
            label: L10n.trainingTime,
            value: form.minutes.map(Double.init),
            suffix: L10n.trainingMinutesUnit,
            kind: .whole,
            wantsFocus: areMinutesMissing,
            onChange: { form.minutes = $0.map { Int($0) } }
        )
        .accessibilityIdentifier("training.minutes")
        if areMinutesMissing {
            LedgerFormNote(L10n.trainingMinutesMissing, tint: Ledger.destructive)
                .padding(.vertical, 8)
        }
        if hasDistance {
            TrainingNumberRow(
                label: L10n.trainingDistance,
                value: form.km,
                suffix: "km",
                onChange: { form.km = $0 }
            )
        }
    }
}

/// Easy, moderate or hard, each with the talk test that tells them apart; a second tap clears it.
private struct CardioEffort: View {
    @Binding var effort: TrainingIntensity?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L10n.trainingEffort)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
            LedgerSegmentedRange(
                selection: Binding(
                    get: { effort },
                    set: { effort = $0 == effort ? nil : $0 }
                ),
                options: TrainingIntensity.allCases.map(Optional.some),
                label: { $0.map { name($0) } ?? "" },
                accessibilityLabel: L10n.trainingEffort,
                isNumeric: false,
                isAnswer: true,
                spokenLabel: { $0.map { "\(name($0)): \(hint($0))" } ?? "" }
            )
            LedgerFormNote(effort.map { hint($0) } ?? L10n.trainingEffortHint)
        }
        .padding(.vertical, 14)
        .ledgerDivider()
    }

    private func name(_ intensity: TrainingIntensity) -> String {
        switch intensity {
        case .easy: L10n.trainingEasy
        case .moderate: L10n.trainingModerate
        case .hard: L10n.trainingHard
        }
    }

    private func hint(_ intensity: TrainingIntensity) -> String {
        switch intensity {
        case .easy: L10n.trainingEasyHint
        case .moderate: L10n.trainingModerateHint
        case .hard: L10n.trainingHardHint
        }
    }
}

/// The estimate, or the way to the body weight it needs.
private struct CardioCalories: View {
    let netKcal: Int?
    let lacksWeight: Bool
    let onLogWeight: () -> Void

    var body: some View {
        if let netKcal {
            LedgerFormNote(L10n.trainingAboutKcal("\(netKcal)"))
                .padding(.top, 12)
        } else if lacksWeight {
            SettingActionRow(
                L10n.trainingNoBodyWeight, systemImage: "chevron.right", divider: false, action: onLogWeight
            )
        }
    }
}

extension View {
    /// Asks before a workout is deleted for good.
    func confirmsDeletingWorkout(isPresented: Binding<Bool>, onDelete: @escaping () -> Void) -> some View {
        alert(L10n.trainingDelete, isPresented: isPresented) {
            Button(L10n.delete, role: .destructive, action: onDelete)
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(L10n.trainingDeleteDescription)
        }
    }
}
