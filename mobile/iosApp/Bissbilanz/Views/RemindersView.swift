import SwiftUI
import UserNotifications

/// Logging reminders (weight/meal/sleep), plus a read-only list of
/// supplement reminders. The notification-permission banner and snooze
/// duration picker live here — moved from `SettingsView.supplementRemindersSection`,
/// which is now just a `NavigationLink` to this view.
struct RemindersView: View {
    @Environment(ReminderRepository.self) private var reminderRepository
    @Environment(SupplementRepository.self) private var supplementRepository
    @Environment(WeightRepository.self) private var weightRepository
    @Environment(SleepRepository.self) private var sleepRepository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(SyncManager.self) private var syncManager

    /// Store screenshot runs: open the first reminder (or a new one) once loaded.
    var opensEditorOnAppear = false

    @State private var reminders: [Reminder] = []
    @State private var supplements: [Supplement] = []
    @State private var isLoading = true
    @State private var showCreateSheet = false
    @State private var editingReminder: Reminder?
    @State private var notificationsAuthorized = true
    @State private var editingSupplement: Supplement?
    @State private var errorMessage: String?

    // Device-local, like SettingsView's own copy — how long a snooze lasts is a
    // property of the phone you're being reminded on, not something to sync.
    @AppStorage(SupplementReminderScheduler.snoozeMinutesKey)
    private var snoozeMinutes = SupplementReminderScheduler.defaultSnoozeMinutes

    private var supplementReminders: [Supplement] {
        supplements.filter { ($0.reminderTimes?.isEmpty ?? true) == false }
    }

    var body: some View {
        List {
            notificationsSection
            remindersSection
            supplementRemindersSection
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 1)
        .navigationTitle(L10n.remindersTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    showCreateSheet = true
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel(L10n.remindersAdd)
            }
        }
        .sheet(isPresented: $showCreateSheet) {
            ReminderEditSheet { saved in
                Task { await afterSave(isFirst: reminders.isEmpty, reminder: saved) }
            }
        }
        .sheet(item: $editingReminder) { reminder in
            ReminderEditSheet(reminder: reminder) { saved in
                Task { await afterSave(isFirst: false, reminder: saved) }
            }
        }
        .sheet(item: $editingSupplement) { supplement in
            SupplementEditSheet(supplement: supplement) { _ in
                Task { await loadData() }
            }
        }
        .refreshable { await loadData() }
        .task {
            await loadData()
            notificationsAuthorized = await SupplementReminderScheduler.authorizationStatus() == .authorized
            if opensEditorOnAppear {
                // After the push has settled: a sheet asked for mid-transition is dropped.
                try? await Task.sleep(for: .milliseconds(800))
                if let first = reminders.first {
                    editingReminder = first
                } else {
                    showCreateSheet = true
                }
            }
        }
        // `reminders` is a manual snapshot, not a live query: a reminder
        // created just before this view appeared can have its optimistic
        // temp id replaced by the server id (`LocalRemap.replaceReminder`)
        // via the background sync drain before the next explicit reload.
        // Without this, `reminders` keeps pointing at the pre-drain id, and
        // toggling/editing/deleting it then fails with "Not found" because
        // that row no longer exists locally under that id.
        .onChange(of: syncManager.pendingCount) { _, _ in
            reloadReminders()
        }
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    // MARK: - Notifications section

    private var snoozeLabel: String {
        Self.snoozeText(snoozeMinutes)
    }

    private static func snoozeText(_ minutes: Int) -> String {
        minutes >= 60 && minutes % 60 == 0 ? L10n.snoozeHours(minutes / 60) : L10n.snoozeMinutes(minutes)
    }

    private var notificationsSection: some View {
        Section {
            SettingChoiceRow(
                L10n.snoozeDuration,
                selection: $snoozeMinutes,
                valueLabel: snoozeLabel,
                divider: false
            ) {
                ForEach(SupplementReminderScheduler.snoozePresets, id: \.self) { minutes in
                    Text(Self.snoozeText(minutes)).tag(minutes)
                }
            }
            .ledgerListRow()

            if !notificationsAuthorized {
                LedgerNotice(
                    L10n.notificationsDisabled,
                    systemImage: "bell.slash",
                    tone: .problem,
                    bleeds: false
                ) {
                    Button(L10n.openSettings) {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    }
                    .buttonStyle(.ledgerSecondary)
                    .controlSize(.small)
                }
                .padding(.vertical, 12)
                .listRowInsets(EdgeInsets(
                    top: 0,
                    leading: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed,
                    bottom: 0,
                    trailing: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed
                ))
                .listRowBackground(Ledger.ground)
                .listRowSeparator(.hidden)
            }
        } header: {
            SettingsListHeader(L10n.ledgerSettingsNotifications)
        }
    }

    // MARK: - Logging reminders

    private var remindersSection: some View {
        Section {
            if isLoading {
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .padding(.vertical, 12)
                .ledgerListRow()
                .listRowSeparator(.hidden)
            } else if reminders.isEmpty {
                SettingsListCaption(L10n.remindersEmpty)
            } else {
                ForEach(reminders) { reminder in
                    reminderRow(reminder)
                }
            }
        } header: {
            SettingsListHeader(L10n.ledgerSettingsLogging)
        }
    }

    private func reminderRow(_ reminder: Reminder) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(kindLabel(reminder))
                    .ledgerType(.bodyDense)
                    .foregroundStyle(reminder.enabled ? Ledger.ink : Ledger.secondary)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(reminder.time)
                        .ledgerType(.metaLarge)
                    Text(scheduleSummary(reminder))
                        .ledgerType(.label)
                }
                .foregroundStyle(Ledger.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { editingReminder = reminder }
            // A bare onTapGesture is invisible to VoiceOver — expose it as a
            // real button action instead of relying on the gesture.
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(kindLabel(reminder))
            .accessibilityValue(summary(reminder))
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { editingReminder = reminder }

            Toggle("", isOn: Binding(
                get: { reminder.enabled },
                set: { newValue in Task { await toggleEnabled(reminder, enabled: newValue) } }
            ))
            .labelsHidden()
            .accessibilityLabel(L10n.remindersEnabled)
        }
        .padding(.vertical, 10)
        .frame(minHeight: SettingsMetric.rowHeight)
        .ledgerListRow()
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                Task { await delete(reminder) }
            } label: {
                Label(L10n.remindersDelete, systemImage: "trash")
            }
            .tint(.ledgerSwipeDestructive)

            Button {
                editingReminder = reminder
            } label: {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(.ledgerSwipeNeutral)
        }
    }

    private func kindLabel(_ reminder: Reminder) -> String {
        switch reminder.kind {
        case .weight: L10n.remindersKindWeight
        case .sleep: L10n.remindersKindSleep
        case .meal: reminder.mealType.map { L10n.mealName($0) } ?? L10n.remindersKindMeal
        }
    }

    /// Days and meal after the time, which is drawn in mono on its own.
    private func scheduleSummary(_ reminder: Reminder) -> String {
        var parts = [weekdaysSummary(reminder.weekdays)]
        if reminder.kind == .meal, let mealType = reminder.mealType {
            parts.append(L10n.mealName(mealType))
        }
        return "· " + parts.joined(separator: " · ")
    }

    private func summary(_ reminder: Reminder) -> String {
        var parts = [reminder.time, weekdaysSummary(reminder.weekdays)]
        if reminder.kind == .meal, let mealType = reminder.mealType {
            parts.append(L10n.mealName(mealType))
        }
        return parts.joined(separator: " · ")
    }

    private func weekdaysSummary(_ weekdays: [Int]) -> String {
        guard weekdays.count < 7 else { return L10n.remindersEveryDay }
        let labels = L10n.supplementWeekdays
        return weekdays.sorted().compactMap { labels.indices.contains($0) ? labels[$0] : nil }
            .joined(separator: ", ")
    }

    // MARK: - Supplement reminders (read-only)

    private var supplementRemindersSection: some View {
        Section {
            if supplementReminders.isEmpty {
                SettingsListCaption(L10n.remindersSupplementsEmpty)
            } else {
                ForEach(supplementReminders) { supplement in
                    Button {
                        editingSupplement = supplement
                    } label: {
                        HStack(spacing: 12) {
                            Text(supplement.name)
                                .ledgerType(.bodyDense)
                                .foregroundStyle(Ledger.ink)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Text((supplement.reminderTimes ?? []).joined(separator: ", "))
                                .ledgerType(.rowValueLarge)
                                .foregroundStyle(Ledger.secondary)
                                .multilineTextAlignment(.trailing)
                        }
                        .frame(minHeight: SettingsMetric.rowHeight)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.ledgerPress)
                    .ledgerListRow()
                }
            }
            SettingsListCaption(L10n.remindersSupplementsDesc)
        } header: {
            SettingsListHeader(L10n.remindersSupplementsTitle)
        }
    }

    // MARK: - Actions

    private func loadData() async {
        isLoading = reminders.isEmpty
        defer { isLoading = false }
        try? await reminderRepository.refresh()
        reloadReminders()
        try? await supplementRepository.refresh()
        supplements = supplementRepository.supplements()
    }

    /// Time-ascending, matching the server list endpoint's own ordering.
    private func reloadReminders() {
        reminders = reminderRepository.reminders().sorted { $0.time < $1.time }
    }

    private func afterSave(isFirst: Bool, reminder: Reminder) async {
        reloadReminders()
        showCreateSheet = false
        editingReminder = nil
        if isFirst {
            notificationsAuthorized = await SupplementReminderScheduler.requestAuthorizationIfNeeded()
        }
        await refill()
    }

    private func toggleEnabled(_ reminder: Reminder, enabled: Bool) async {
        do {
            _ = try await reminderRepository.updateReminder(id: reminder.id, ReminderUpdate(enabled: enabled))
            reloadReminders()
            await refill()
        } catch {
            // Reload even on failure: a "Not found" here almost always means
            // `reminder.id` was a pre-drain temp id that the background sync
            // already replaced (see the `pendingCount` `onChange` above), so
            // the row itself is fine — only this stale reference to it is
            // not. Without the reload the row would keep failing every
            // toggle until something else happened to refresh the list.
            reloadReminders()
            errorMessage = error.localizedDescription
        }
    }

    private func delete(_ reminder: Reminder) async {
        do {
            try await reminderRepository.deleteReminder(id: reminder.id)
            reloadReminders()
            await refill()
        } catch {
            reloadReminders()
            errorMessage = error.localizedDescription
        }
    }

    private func refill() async {
        await SupplementReminderScheduler.refill(
            supplementRepository: supplementRepository,
            reminders: ReminderScheduler.SchedulingDependencies(
                reminderRepository: reminderRepository,
                weightRepository: weightRepository,
                sleepRepository: sleepRepository,
                entryRepository: entryRepository
            )
        )
    }
}
