import SwiftUI
import UserNotifications

struct SupplementEditSheet: View {
    @Environment(SupplementRepository.self) private var supplementRepository
    @Environment(\.dismiss) private var dismiss

    let existingSupplement: Supplement?
    let onSaved: (Supplement) -> Void

    @State private var name = ""
    @State private var scheduleType: ScheduleType = .daily
    @State private var scheduleDays: Set<Int> = []
    @State private var timeOfDay = "anytime"
    @State private var reminderTimes: [String] = []
    @State private var notificationsAuthorized = true
    @State private var isActive = true
    @State private var ingredientRows: [IngredientInputRow] = [IngredientInputRow()]
    @State private var isSaving = false
    @State private var errorMessage: String?

    struct IngredientInputRow: Identifiable {
        let id = UUID()
        var name: String = ""
        var dosage: String = ""
        var dosageUnit: String = "mg"
        /// Original ingredientsText preserved verbatim when it can't be parsed as
        /// "<number> <unit>" — round-trips free-form labels without loss.
        var originalText: String?
    }

    init(supplement: Supplement? = nil, onSaved: @escaping (Supplement) -> Void = { _ in }) {
        existingSupplement = supplement
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            List {
                LedgerScreenHeader(
                    eyebrow: L10n.supplements,
                    title: existingSupplement != nil ? L10n.editSupplement : L10n.createSupplement
                ) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .padding(.bottom, 10)
                .ledgerBlockRow(top: 20)

                TextField(L10n.name, text: $name)
                    .ledgerOutlinedField()
                    .ledgerBlockRow(top: 4)
                Toggle(L10n.active, isOn: $isActive)
                    .ledgerType(.bodyDense)
                    .frame(minHeight: 48)
                    .ledgerListRow()

                SupplementScheduleFields(
                    scheduleType: $scheduleType,
                    scheduleDays: $scheduleDays,
                    timeOfDay: $timeOfDay
                )
                SupplementReminderFields(
                    reminderTimes: $reminderTimes,
                    notificationsAuthorized: $notificationsAuthorized,
                    timeOfDay: timeOfDay
                )
                SupplementIngredientFields(rows: $ingredientRows)

                if let errorMessage {
                    Text(errorMessage)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.destructive)
                        .ledgerBlockRow(top: 16)
                }
                Color.clear
                    .frame(height: 16)
                    .ledgerBlockRow(top: 0)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(!isValid || isSaving)
                }
            }
            .keyboardDismissable()
            .onAppear { prefill() }
        }
        .ledgerSheetBackground()
    }

    private var isValid: Bool {
        SupplementFormValidator.isValid(
            name: name,
            scheduleType: scheduleType,
            scheduleDays: scheduleDays,
            ingredients: ingredientRows.map { row in
                SupplementFormValidator.Ingredient(
                    name: row.name,
                    dosage: row.dosage,
                    hasOriginalText: !(row.originalText ?? "").isEmpty
                )
            }
        )
    }

    /// Parses "42 mg" out of an existing ingredientsText. Returns (dosage, unit,
    /// original) where `original` is non-nil when we couldn't fully parse the
    /// text so the caller keeps the raw string around for round-trip safety.
    private func parseDosage(_ text: String?) -> (Double?, String, String?) {
        guard let text = text?.trimmingCharacters(in: .whitespaces), !text.isEmpty else {
            return (nil, "mg", nil)
        }
        let pattern = #"^\s*([\d.]+)\s*(\S+)\s*$"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
              match.numberOfRanges == 3,
              let doseRange = Range(match.range(at: 1), in: text),
              let unitRange = Range(match.range(at: 2), in: text),
              let dose = Double(text[doseRange])
        else {
            return (nil, "mg", text)
        }
        return (dose, String(text[unitRange]), nil)
    }

    private func prefill() {
        guard let s = existingSupplement else { return }
        name = s.name
        scheduleType = s.scheduleType
        scheduleDays = Set(s.scheduleDays ?? [])
        timeOfDay = s.timeOfDay ?? "anytime"
        reminderTimes = s.reminderTimes ?? []
        isActive = s.isActive
        let rows = s.ingredients.map { ing -> IngredientInputRow in
            let parsed = parseDosage(ing.food.ingredientsText)
            return IngredientInputRow(
                name: ing.food.name,
                dosage: parsed.0.map { "\($0)" } ?? "",
                dosageUnit: parsed.1,
                originalText: parsed.2
            )
        }
        ingredientRows = rows.isEmpty ? [IngredientInputRow()] : rows
    }

    /// Distinct and sorted, once, on the way out — two rows on the same time would
    /// arm two notifications against one identifier, and the server stores them sorted.
    private var storedReminderTimes: [String] {
        Array(Set(reminderTimes)).sorted()
    }

    private func save() async {
        isSaving = true
        errorMessage = nil

        let ingredientInputs = ingredientRows.enumerated().map { idx, row -> SupplementIngredientInput in
            let dose = Double.parseUserInput(row.dosage) ?? 0
            let label: String = if dose > 0 {
                "\(row.dosage) \(row.dosageUnit)"
            } else {
                row.originalText ?? ""
            }
            return SupplementIngredientInput(
                foodId: nil,
                food: SupplementBackingFoodInput(
                    name: row.name,
                    servingSize: 1,
                    servingUnit: "g",
                    calories: 0,
                    protein: 0,
                    carbs: 0,
                    fat: 0,
                    fiber: 0,
                    ingredientsText: label
                ),
                servings: 1,
                sortOrder: idx
            )
        }

        do {
            let saved: Supplement
            if let existing = existingSupplement {
                let update = SupplementUpdate(
                    name: name,
                    scheduleType: scheduleType,
                    scheduleDays: scheduleDays.isEmpty ? nil : Array(scheduleDays).sorted(),
                    isActive: isActive,
                    timeOfDay: timeOfDay,
                    reminderTimes: storedReminderTimes,
                    ingredients: ingredientInputs
                )
                saved = try await supplementRepository.updateSupplement(id: existing.id, update)
            } else {
                let create = SupplementCreate(
                    name: name,
                    scheduleType: scheduleType,
                    scheduleDays: scheduleDays.isEmpty ? nil : Array(scheduleDays).sorted(),
                    isActive: isActive,
                    timeOfDay: timeOfDay,
                    reminderTimes: storedReminderTimes,
                    ingredients: ingredientInputs
                )
                saved = try await supplementRepository.createSupplement(create)
            }
            await SupplementReminderScheduler.refill(supplementRepository: supplementRepository)
            onSaved(saved)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}

// MARK: - Schedule

/// How often (and on which weekdays) and at what time of day.
private struct SupplementScheduleFields: View {
    @Binding var scheduleType: ScheduleType
    @Binding var scheduleDays: Set<Int>
    @Binding var timeOfDay: String

    private static let scheduleTypes: [ScheduleType] = [.daily, .everyOtherDay, .weekly, .specificDays]
    private static let timesOfDay = ["morning", "noon", "evening", "anytime"]

    private static func scheduleLabel(_ type: ScheduleType) -> String {
        switch type {
        case .daily: L10n.daily
        case .everyOtherDay: L10n.everyOtherDay
        case .weekly: L10n.weekly
        case .specificDays: L10n.custom
        }
    }

    private static func timeOfDayLabel(_ time: String) -> String {
        switch time {
        case "morning": L10n.morning
        case "noon": L10n.noon
        case "evening": L10n.evening
        default: L10n.anytime
        }
    }

    var body: some View {
        LedgerSectionHeader(L10n.schedule)
            .ledgerBlockRow(top: 26)
        LedgerChoiceRow(
            label: L10n.type,
            selection: $scheduleType,
            options: Self.scheduleTypes,
            title: { Self.scheduleLabel($0) }
        )
        .ledgerListRow()
        if SupplementFormValidator.requiresScheduleDays(scheduleType) {
            SupplementWeekdayPicker(scheduleDays: $scheduleDays)
                .padding(.vertical, 10)
                .ledgerListRow()
        }
        LedgerChoiceRow(
            label: L10n.timeOfDay,
            selection: $timeOfDay,
            options: Self.timesOfDay,
            title: { Self.timeOfDayLabel($0) }
        )
        .ledgerListRow()
    }
}

/// Seven outlined day buttons, the chosen ones solid ink; a destructive line
/// when none is chosen.
private struct SupplementWeekdayPicker: View {
    @Binding var scheduleDays: Set<Int>

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = Ledger.Metric.rangeHeight

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 4) {
                ForEach(0 ..< 7, id: \.self) { day in
                    dayButton(day)
                }
            }
            if scheduleDays.isEmpty {
                Text(L10n.supplementDaysRequired)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
            }
        }
    }

    private func dayButton(_ day: Int) -> some View {
        let isSelected = scheduleDays.contains(day)
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
        return Button {
            if isSelected {
                scheduleDays.remove(day)
            } else {
                scheduleDays.insert(day)
            }
        } label: {
            Text(L10n.supplementWeekdays[day])
                .ledgerType(isSelected ? .labelStrong : .labelMedium)
                .foregroundStyle(isSelected ? Ledger.onInk : Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, minHeight: height)
                .background(isSelected ? Ledger.ink : Ledger.ground, in: shape)
                .overlay { shape.strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule) }
                .contentShape(shape)
        }
        .buttonStyle(.ledgerPress)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Reminders

/// Reminder times, plus the permission prompt.
///
/// Permission is requested when the *first* time is added — the moment of intent.
/// Times save either way: they are server-side data other devices act on, and only
/// this phone's delivery is gated.
private struct SupplementReminderFields: View {
    @Binding var reminderTimes: [String]
    @Binding var notificationsAuthorized: Bool
    let timeOfDay: String

    private static let maxReminderTimes = 6

    /// The label is only a grouping header, but it's the best hint we have for what clock
    /// time the user actually means, so it seeds the first row.
    private static func defaultReminderTime(for timeOfDay: String) -> String {
        switch timeOfDay {
        case "noon": "12:00"
        case "evening": "20:00"
        default: "08:00"
        }
    }

    var body: some View {
        LedgerSectionHeader(L10n.reminders) {
            Button(action: addReminderTime) {
                LedgerIconGlyph(systemImage: "plus", tint: Ledger.accent)
            }
            .buttonStyle(.ledgerPress)
            .disabled(reminderTimes.count >= Self.maxReminderTimes)
            .accessibilityLabel(L10n.addReminderTime)
            .padding(.vertical, -12)
            .padding(.trailing, -10)
        }
        .ledgerBlockRow(top: 26)
        .task {
            notificationsAuthorized = await SupplementReminderScheduler.authorizationStatus() == .authorized
        }
        if reminderTimes.isEmpty {
            Text(L10n.noReminders)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .ledgerListRow()
        } else {
            ForEach(Array(reminderTimes.enumerated()), id: \.offset) { index, _ in
                LedgerTimePickerRow(L10n.ledgerBodyReminderNumber(index + 1), selection: reminderBinding(at: index))
                    .ledgerListRow()
            }
            .onDelete { offsets in
                reminderTimes.remove(atOffsets: offsets)
            }
        }
        if !reminderTimes.isEmpty, !notificationsAuthorized {
            // A denied authorization can never be re-prompted, so the system settings
            // page is the only route left.
            VStack(alignment: .leading, spacing: 6) {
                Text(L10n.notificationsDisabled)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
                Button(L10n.openSettings) {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .buttonStyle(.ledgerTertiary)
            }
            .ledgerBlockRow(top: 10)
        }
    }

    private func addReminderTime() {
        let isFirst = reminderTimes.isEmpty
        // Prefer the label's time, then the other presets, so a second row can't silently
        // collide with the first.
        let candidates = [Self.defaultReminderTime(for: timeOfDay), "08:00", "12:00", "20:00"]
        let next = candidates.first { !reminderTimes.contains($0) } ?? "08:00"
        reminderTimes = (reminderTimes + [next]).sorted()
        if isFirst {
            Task {
                notificationsAuthorized = await SupplementReminderScheduler.requestAuthorizationIfNeeded()
            }
        }
    }

    /// Bridges the stored "HH:MM" string to the picker's Date. Writes the row in
    /// place and leaves the order alone: the picker fires on every wheel stop, so
    /// re-sorting here would shuffle the row out from under the wheel mid-edit and
    /// de-duplicating would shorten the list while a later row is still bound to its
    /// old index. `save()` sorts and de-duplicates once, which is all the server (and
    /// the notification identifiers) need.
    private func reminderBinding(at index: Int) -> Binding<Date> {
        Binding(
            get: {
                guard reminderTimes.indices.contains(index) else { return Date() }
                let parsed = SupplementSchedule.parseTime(reminderTimes[index]) ?? (hour: 8, minute: 0)
                return Calendar.current.date(
                    bySettingHour: parsed.hour, minute: parsed.minute, second: 0, of: Date()
                ) ?? Date()
            },
            set: { newValue in
                guard reminderTimes.indices.contains(index) else { return }
                let components = Calendar.current.dateComponents([.hour, .minute], from: newValue)
                reminderTimes[index] = String(
                    format: "%02d:%02d", components.hour ?? 8, components.minute ?? 0
                )
            }
        )
    }
}

// MARK: - Ingredients

/// One block per ingredient: its number with a remove button, the name, and
/// the dose and unit side by side, all outlined.
private struct SupplementIngredientFields: View {
    @Binding var rows: [SupplementEditSheet.IngredientInputRow]

    var body: some View {
        LedgerSectionHeader(L10n.ledgerBodyIngredientsCount(rows.count)) {
            Button {
                rows.append(SupplementEditSheet.IngredientInputRow())
            } label: {
                LedgerIconGlyph(systemImage: "plus", tint: Ledger.accent)
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(L10n.add)
            .padding(.vertical, -12)
            .padding(.trailing, -10)
        }
        .ledgerBlockRow(top: 26)
        ForEach($rows) { $row in
            SupplementIngredientBlock(
                number: (rows.firstIndex { $0.id == row.id } ?? 0) + 1,
                row: $row,
                onRemove: { remove(row.id) }
            )
            .ledgerListRow()
        }
        .onDelete { indices in
            rows.remove(atOffsets: indices)
            if rows.isEmpty {
                rows = [SupplementEditSheet.IngredientInputRow()]
            }
        }
    }

    private func remove(_ id: UUID) {
        rows.removeAll { $0.id == id }
        if rows.isEmpty {
            rows = [SupplementEditSheet.IngredientInputRow()]
        }
    }
}

private struct SupplementIngredientBlock: View {
    let number: Int
    @Binding var row: SupplementEditSheet.IngredientInputRow
    let onRemove: () -> Void

    @ScaledMetric(relativeTo: .body) private var unitWidth: CGFloat = 88

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(L10n.ledgerBodyIngredientNumber(number))
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                LedgerIconButton(systemImage: "xmark", accessibilityLabel: L10n.delete, tint: Ledger.secondary, action: onRemove)
                    .padding(.trailing, -10)
            }
            TextField(L10n.name, text: $row.name)
                .ledgerOutlinedField()
            HStack(spacing: 8) {
                TextField(L10n.dose, text: $row.dosage)
                    .keyboardType(.decimalPad)
                    .ledgerType(.rowValueLarge)
                    .ledgerOutlinedField()
                TextField(L10n.unit, text: $row.dosageUnit)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .ledgerOutlinedField()
                    .frame(width: unitWidth)
            }
        }
        .padding(.vertical, 12)
    }
}
