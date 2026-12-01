import SwiftUI

struct ReminderEditSheet: View {
    @Environment(ReminderRepository.self) private var reminderRepository
    @Environment(BissbilanzAPI.self) private var api
    @Environment(\.dismiss) private var dismiss

    let existingReminder: Reminder?
    let onSaved: (Reminder) -> Void

    @State private var kind: ReminderKind = .weight
    @State private var mealType = ""
    @State private var time = Calendar.current.date(bySettingHour: 8, minute: 0, second: 0, of: Date()) ?? Date()
    @State private var weekdays: Set<Int> = Set(0 ... 6)
    @State private var enabled = true
    @State private var mealTypes: [String] = WidgetSnapshotWriter.standardMealTypes
    @State private var isSaving = false
    @State private var errorMessage: String?

    private var weekdayLabels: [String] {
        L10n.supplementWeekdays
    }

    init(reminder: Reminder? = nil, onSaved: @escaping (Reminder) -> Void = { _ in }) {
        existingReminder = reminder
        self.onSaved = onSaved
        if let reminder {
            _kind = State(initialValue: reminder.kind)
            _mealType = State(initialValue: reminder.mealType ?? "")
            _weekdays = State(initialValue: Set(reminder.weekdays))
            _enabled = State(initialValue: reminder.enabled)
            if let parsed = SupplementSchedule.parseTime(reminder.time) {
                let date = Calendar.current.date(
                    bySettingHour: parsed.hour, minute: parsed.minute, second: 0, of: Date()
                )
                if let date {
                    _time = State(initialValue: date)
                }
            }
        }
    }

    private var isValid: Bool {
        !weekdays.isEmpty && (kind != .meal || !mealType.isEmpty)
    }

    private var kindLabel: String {
        switch kind {
        case .weight: L10n.remindersKindWeight
        case .meal: L10n.remindersKindMeal
        case .sleep: L10n.remindersKindSleep
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                    LedgerScreenHeader(
                        eyebrow: L10n.reminders,
                        title: existingReminder == nil ? L10n.remindersAdd : L10n.remindersEdit
                    ) {
                        Button(L10n.cancel) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    SettingsSection(L10n.ledgerSettingsReminder) {
                        SettingChoiceRow(L10n.remindersKind, selection: $kind, valueLabel: kindLabel) {
                            Text(L10n.remindersKindWeight).tag(ReminderKind.weight)
                            Text(L10n.remindersKindMeal).tag(ReminderKind.meal)
                            Text(L10n.remindersKindSleep).tag(ReminderKind.sleep)
                        }
                        if kind == .meal {
                            SettingChoiceRow(
                                L10n.remindersMealType,
                                selection: $mealType,
                                valueLabel: L10n.mealName(mealType)
                            ) {
                                ForEach(mealTypes, id: \.self) { name in
                                    Text(L10n.mealName(name)).tag(name)
                                }
                            }
                        }
                        LedgerTimeRow(L10n.remindersTime, selection: $time)
                        SettingToggleRow(L10n.remindersEnabled, isOn: $enabled)
                    }
                    if showsHealthKitHint {
                        LedgerNotice(L10n.remindersHealthKitHint, systemImage: "heart.text.square")
                    }
                    SettingsSection(L10n.remindersWeekdays) {
                        LedgerWeekdayPicker(selection: $weekdays, labels: weekdayLabels)
                            .padding(.top, 14)
                    }
                    if let errorMessage {
                        SettingCaption(errorMessage, color: Ledger.destructive)
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 20)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.remindersSave) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(!isValid || isSaving)
                }
            }
            .task {
                await loadMealTypes()
            }
        }
    }

    /// Weight/sleep reminders are redundant once the matching Apple Health
    /// import is already logging the day automatically.
    private var showsHealthKitHint: Bool {
        switch kind {
        case .weight: UserDefaults.standard.bool(forKey: HealthKitService.syncEnabledKey)
        case .sleep: UserDefaults.standard.bool(forKey: HealthKitService.readSleepEnabledKey)
        case .meal: false
        }
    }

    private func loadMealTypes() async {
        let custom = (try? await api.getMealTypes())?.map(\.name) ?? []
        let combined = WidgetSnapshotWriter.standardMealTypes + custom.filter {
            !WidgetSnapshotWriter.standardMealTypes.contains($0)
        }
        mealTypes = combined
        if mealType.isEmpty {
            mealType = combined.first ?? ""
        }
    }

    private func timeString() -> String {
        let components = Calendar.current.dateComponents([.hour, .minute], from: time)
        return String(format: "%02d:%02d", components.hour ?? 8, components.minute ?? 0)
    }

    private func save() async {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            let saved: Reminder
            if let existingReminder {
                saved = try await reminderRepository.updateReminder(
                    id: existingReminder.id,
                    ReminderUpdate(
                        kind: kind,
                        // Explicitly wrapped: the form always knows the full
                        // desired state, so this is never "leave it alone" —
                        // see `ReminderUpdate.mealType`'s doc.
                        mealType: .some(kind == .meal ? mealType : nil),
                        time: timeString(),
                        weekdays: Array(weekdays).sorted(),
                        enabled: enabled
                    )
                )
            } else {
                saved = try await reminderRepository.createReminder(ReminderCreate(
                    kind: kind,
                    mealType: kind == .meal ? mealType : nil,
                    time: timeString(),
                    weekdays: Array(weekdays).sorted(),
                    enabled: enabled
                ))
            }
            onSaved(saved)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
