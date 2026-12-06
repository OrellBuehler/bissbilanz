import SwiftUI
import TipKit

enum FastingProtocolOption: String, CaseIterable, Identifiable {
    case sixteenEight
    case eighteenSix
    case twentyFour
    case custom

    var id: String {
        rawValue
    }

    var label: String {
        switch self {
        case .sixteenEight: "16:8"
        case .eighteenSix: "18:6"
        case .twentyFour: "20:4"
        case .custom: L10n.ledgerBodyCustomShort
        }
    }

    var fastingHours: Int? {
        switch self {
        case .sixteenEight: 16
        case .eighteenSix: 18
        case .twentyFour: 20
        case .custom: nil
        }
    }
}

struct FastingView: View {
    @Environment(FastingTimerManager.self) private var fastingManager
    /// Pushed (dashboard, Settings) rather than a tab root: the native bar
    /// stays then, with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var selectedProtocol: FastingProtocolOption = .sixteenEight
    @State private var customHours = 16
    @State private var showEndConfirmation = false
    @State private var showDiscardConfirmation = false
    /// Nil means "now" — the start row shows a plain "Now" until the user
    /// back-dates the start, so a fast started on time carries no stale instant.
    @State private var customStart: Date?
    /// Whether the back-dating wheels are open under the start row.
    @State private var showsCustomStartPicker = false
    @State private var showAdjustStart = false
    @State private var editingSession: FastingSession?
    @State private var showTipHelp = false
    private let fastingLiveActivityTip = FastingLiveActivityTip()

    private var targetHours: Int {
        selectedProtocol.fastingHours ?? customHours
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if !isPresented {
                    LedgerScreenHeader(title: L10n.fasting)
                        .padding(.bottom, 22)
                }
                if let session = fastingManager.session {
                    FastingActiveSection(
                        session: session,
                        onAdjustStart: { showAdjustStart = true },
                        onChangeTarget: { hours in
                            Task { await fastingManager.changeTarget(hours: hours) }
                        }
                    )
                } else {
                    FastingStartSection(
                        selectedProtocol: $selectedProtocol,
                        customHours: $customHours,
                        customStart: $customStart,
                        showsCustomStartPicker: $showsCustomStartPicker
                    )
                }
                TipView(fastingLiveActivityTip) { action in
                    guard action.id == "learn_more" else { return }
                    showTipHelp = true
                }
                .ledgerTip()
                .padding(.top, 22)

                if !fastingManager.liveActivitiesEnabled {
                    FastingNote(text: L10n.fastingLiveActivityHint, systemImage: "info.circle")
                        .padding(.top, 22)
                }

                FastingHistorySection(
                    history: fastingManager.history,
                    onEdit: { editingSession = $0 },
                    onDelete: { fastingManager.deleteHistory(id: $0.id) }
                )
                .padding(.top, 30)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, isPresented ? 12 : 8)
            .padding(.bottom, Ledger.Metric.screenPadding)
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        // The actions in a bottom bar, as on Android; in a tab it sits on
        // top of the tab bar.
        .safeAreaInset(edge: .bottom, spacing: 0) {
            LedgerBottomBar {
                FastingActions(
                    isRunning: fastingManager.session != nil,
                    onStart: { startFast() },
                    onEnd: { showEndConfirmation = true },
                    onDiscard: { showDiscardConfirmation = true }
                )
            }
        }
        .navigationTitle(L10n.fasting)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerNavigationBar(isRoot: !isPresented)
        .sheet(isPresented: $showTipHelp) {
            SafariView(url: HelpLink.url(for: .bodyTracking))
                .ledgerSheet()
        }
        .task {
            fastingManager.refresh()
            await fastingManager.refreshFromServer()
        }
        .sheet(isPresented: $showAdjustStart) {
            Group {
                if let session = fastingManager.session {
                    FastingStartSheet(startedAt: session.startedAt) { newStart in
                        Task { await fastingManager.changeStart(newStart) }
                    }
                }
            }
            .ledgerSheet()
        }
        .sheet(item: $editingSession) { session in
            FastingEditSheet(
                session: session,
                onSave: { fastingManager.updateHistory($0) },
                onDelete: { fastingManager.deleteHistory(id: session.id) }
            )
            .ledgerSheet()
        }
        .confirmationDialog(
            L10n.fastingEndConfirmation,
            isPresented: $showEndConfirmation,
            titleVisibility: .visible
        ) {
            Button(L10n.endFast) {
                Task {
                    await fastingManager.stop()
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                }
            }
            Button(L10n.fastingDiscard, role: .destructive) {
                discardFast()
            }
        }
        .confirmationDialog(
            L10n.fastingDiscard,
            isPresented: $showDiscardConfirmation,
            titleVisibility: .hidden
        ) {
            Button(L10n.fastingDiscard, role: .destructive) {
                discardFast()
            }
        }
    }

    private func startFast() {
        fastingManager.start(targetHours: targetHours, startedAt: customStart ?? Date())
        customStart = nil
        showsCustomStartPicker = false
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    private func discardFast() {
        Task {
            await fastingManager.discard()
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        }
    }
}

enum FastingFormatting {
    static func duration(_ interval: TimeInterval) -> String {
        let formatter = DateComponentsFormatter()
        formatter.allowedUnits = [.hour, .minute]
        formatter.unitsStyle = .abbreviated
        return formatter.string(from: max(interval, 0)) ?? "0"
    }

    /// "21:00" when the instant is today, otherwise the date and the time.
    @MainActor
    static func startLabel(_ date: Date) -> String {
        if date.isToday {
            return DateFormatting.timeString(from: date)
        }
        return "\(LedgerDateFormat.day(date)) \(DateFormatting.timeString(from: date))"
    }
}

// MARK: - Active fast

/// The elapsed time as the display figure under the target, the progress
/// toward it, then this fast's start, target and end as a ledger.
private struct FastingActiveSection: View {
    let session: FastingSession
    let onAdjustStart: () -> Void
    let onChangeTarget: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            FastingElapsedFigure(session: session)
            LedgerSectionHeader(L10n.ledgerBodyThisFast)
                .padding(.top, 30)
            Button(action: onAdjustStart) {
                FastingValueRow(label: L10n.fastingStarted, value: FastingFormatting.startLabel(session.startedAt)) {
                    Image(systemName: "pencil")
                        .font(.ledger(.footnote, weight: .semibold))
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(L10n.fastingAdjustStart)
            .accessibilityValue(FastingFormatting.startLabel(session.startedAt))
            LedgerChoiceRow(
                L10n.fastingTarget,
                selection: Binding(get: { session.targetHours }, set: onChangeTarget),
                options: Array(Set([14, 16, 18, 20, 24, 36, session.targetHours])).sorted(),
                isNumeric: true,
                title: { L10n.fastingTargetHours($0) }
            )
            .ledgerDivider()
            FastingValueRow(
                label: L10n.fastingEnds,
                value: DateFormatting.timeString(from: session.targetEndDate),
                showsDivider: false
            ) {
                EmptyView()
            }
        }
    }
}

private struct FastingElapsedFigure: View {
    let session: FastingSession

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            let elapsed = timeline.date.timeIntervalSince(session.startedAt)
            let target = TimeInterval(session.targetHours) * 3600
            let progress = min(elapsed / max(target, 60), 1)
            let reached = progress >= 1
            VStack(alignment: .leading, spacing: 10) {
                Text(L10n.fastingTargetHours(session.targetHours))
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                Text(timerInterval: session.elapsedRange, countsDown: false)
                    .ledgerType(.display)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                LedgerBar(value: progress, tint: reached ? Ledger.positive : Ledger.ink, height: 6)
                    .padding(.top, 6)
                HStack(alignment: .firstTextBaseline) {
                    Text(L10n.fastingOfTargetHours(session.targetHours))
                        .foregroundStyle(Ledger.secondary)
                    Spacer(minLength: 8)
                    if reached {
                        Text(L10n.fastingTargetReached)
                            .ledgerType(.labelStrong)
                            .foregroundStyle(Ledger.positive)
                    } else {
                        Text(L10n.ledgerBodyToGo(FastingFormatting.duration(target - elapsed)))
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .ledgerType(.label)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.fasting)
            .accessibilityValue(
                "\(FastingFormatting.duration(elapsed)) "
                    + L10n.fastingOfTargetHours(session.targetHours)
                    + (reached ? ", \(L10n.fastingTargetReached)" : "")
            )
        }
    }
}

/// Label left, a mono value right with an optional trailing glyph.
private struct FastingValueRow<Accessory: View>: View {
    let label: String
    let value: String
    var showsDivider = true
    @ViewBuilder let accessory: Accessory

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 48

    var body: some View {
        HStack(spacing: 10) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(value)
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            accessory
        }
        .frame(minHeight: minHeight)
        .contentShape(Rectangle())
        .ledgerDivider(showsDivider)
    }
}

// MARK: - Start

/// The target the chosen protocol sets as the figure, the protocol, and when
/// the fast began (back-dated when the timer was started late).
private struct FastingStartSection: View {
    @Binding var selectedProtocol: FastingProtocolOption
    @Binding var customHours: Int
    @Binding var customStart: Date?
    @Binding var showsCustomStartPicker: Bool

    private var hours: Int {
        selectedProtocol.fastingHours ?? customHours
    }

    private var description: String {
        if selectedProtocol == .custom {
            return L10n.fastingCustomDescription(customHours)
        }
        return L10n.fastingProtocolDescription(fasting: hours, eating: 24 - hours)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L10n.fastingNotRunning.trimmingCharacters(in: CharacterSet(charactersIn: ".")))
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
            LedgerHeroNumber(
                value: "\(hours)",
                unit: L10n.ledgerBodyHoursUnit,
                valueColor: Ledger.ink,
                type: .display
            )
            .padding(.top, 8)
            Text(description)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 8)

            LedgerSectionHeader(L10n.fastingProtocol)
                .padding(.top, 30)
            LedgerSegmentedRange(
                selection: $selectedProtocol,
                options: FastingProtocolOption.allCases,
                label: { $0.label },
                accessibilityLabel: L10n.fastingProtocol,
                isWord: { $0 == .custom }
            )
            .padding(.top, 14)
            if selectedProtocol == .custom {
                HStack(spacing: 12) {
                    Text(L10n.hours)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    LedgerStepper(
                        value: "\(customHours) h",
                        accessibilityLabel: L10n.hours,
                        canDecrement: customHours > 1,
                        canIncrement: customHours < 48,
                        onDecrement: { customHours = max(customHours - 1, 1) },
                        onIncrement: { customHours = min(customHours + 1, 48) }
                    )
                }
                .padding(.top, 14)
            }
            FastingStartTimeRow(customStart: $customStart, showsPicker: $showsCustomStartPicker)
                .padding(.top, 10)
        }
    }
}

/// Forgot to start the timer before bed? Back-date the start here; the bar,
/// the Live Activity and the history all count from it. The wheels drop in
/// below the row rather than into the system's compact popover, which throws
/// away a wheel that hasn't settled when it is dismissed by a tap outside.
private struct FastingStartTimeRow: View {
    @Binding var customStart: Date?
    @Binding var showsPicker: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let start = customStart {
                HStack(spacing: 4) {
                    Button {
                        withAnimation(reduceMotion ? nil : .snappy) { showsPicker.toggle() }
                    } label: {
                        FastingValueRow(
                            label: L10n.fastingStartedAt,
                            value: FastingFormatting.startLabel(start),
                            showsDivider: false
                        ) {
                            Image(systemName: "pencil")
                                .font(.ledger(.footnote, weight: .semibold))
                                .foregroundStyle(showsPicker ? Ledger.accent : Ledger.secondary)
                        }
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.fastingStartedAt)
                    .accessibilityValue(FastingFormatting.startLabel(start))
                    LedgerIconButton(
                        systemImage: "xmark",
                        accessibilityLabel: L10n.fastingStartNow,
                        tint: Ledger.secondary
                    ) {
                        customStart = nil
                        showsPicker = false
                    }
                    .padding(.trailing, -10)
                }
                if showsPicker {
                    DatePicker(
                        L10n.fastingStartedAt,
                        selection: Binding(
                            get: { customStart ?? Date() },
                            set: { customStart = min($0, Date()) }
                        ),
                        in: DateFormatting.entryDateRange.lowerBound ... Date(),
                        displayedComponents: [.date, .hourAndMinute]
                    )
                    .datePickerStyle(.wheel)
                    .labelsHidden()
                    .frame(maxWidth: .infinity)
                }
            } else {
                Button {
                    customStart = Date()
                    showsPicker = true
                } label: {
                    FastingValueRow(label: L10n.fastingStartedAt, value: L10n.fastingStartNow, showsDivider: false) {
                        Image(systemName: "pencil")
                            .font(.ledger(.footnote, weight: .semibold))
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .buttonStyle(.ledgerPress)
                .accessibilityLabel(L10n.fastingStartedAt)
                .accessibilityValue(L10n.fastingStartNow)
            }
        }
    }
}

/// Start, or end and discard, the fast: full-width Ledger buttons, the
/// discard one in the destructive outline.
private struct FastingActions: View {
    let isRunning: Bool
    let onStart: () -> Void
    let onEnd: () -> Void
    let onDiscard: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            if isRunning {
                Button(L10n.discard, role: .destructive, action: onDiscard)
                    .buttonStyle(.ledgerSecondaryWide)
                    .frame(maxWidth: 160)
                Button(L10n.endFast, action: onEnd)
                    .buttonStyle(.ledgerPrimaryWide)
                    .accessibilityIdentifier("fasting.end")
            } else {
                Button(L10n.startFast, action: onStart)
                    .buttonStyle(.ledgerPrimaryWide)
                    .accessibilityIdentifier("fasting.start")
            }
        }
        .controlSize(.large)
    }
}

// MARK: - Notes and history

/// A quiet explanatory line with a leading glyph and a hairline below.
private struct FastingNote: View {
    let text: String
    let systemImage: String

    var body: some View {
        LedgerFormNote(text, systemImage: systemImage)
            .padding(.bottom, 12)
    }
}

private struct FastingHistorySection: View {
    let history: [FastingSession]
    let onEdit: (FastingSession) -> Void
    let onDelete: (FastingSession) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.history)
            if history.isEmpty {
                LedgerRow(label: L10n.fastingNoHistory, value: "", labelColor: Ledger.secondary, showsDivider: false)
            } else {
                ForEach(Array(history.prefix(15))) { session in
                    FastingHistoryRow(
                        session: session,
                        showsDivider: session.id != history.prefix(15).last?.id,
                        onEdit: onEdit,
                        onDelete: onDelete
                    )
                }
                Text(L10n.fastingHistoryHint)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .padding(.top, 10)
            }
        }
    }
}

/// One finished fast: its day in mono with the times and target under it,
/// the duration right, in the positive tone with a check when it reached the
/// target.
private struct FastingHistoryRow: View {
    let session: FastingSession
    let showsDivider: Bool
    let onEdit: (FastingSession) -> Void
    let onDelete: (FastingSession) -> Void

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 56

    private var subtitle: String {
        let target = L10n.fastingTargetHours(session.targetHours)
        guard let endedAt = session.endedAt else { return target }
        let start = DateFormatting.timeString(from: session.startedAt)
        let end = DateFormatting.timeString(from: endedAt)
        return "\(start) \u{2013} \(end) \u{00B7} \(target)"
    }

    var body: some View {
        Button {
            onEdit(session)
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(LedgerDateFormat.day(session.startedAt))
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.ink)
                    Text(subtitle)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(FastingFormatting.duration(session.duration ?? 0))
                    .ledgerType(.rowValueLarge)
                    .foregroundStyle(session.reachedTarget ? Ledger.positive : Ledger.ink)
                if session.reachedTarget {
                    Image(systemName: "checkmark")
                        .font(.ledger(.footnote, weight: .bold))
                        .foregroundStyle(Ledger.positive)
                        .accessibilityLabel(L10n.fastingTargetReached)
                }
            }
            .padding(.vertical, 8)
            .frame(minHeight: minHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .ledgerDivider(showsDivider)
        .accessibilityElement(children: .combine)
        .contextMenu {
            Button {
                onEdit(session)
            } label: {
                Label(L10n.edit, systemImage: "pencil")
            }
            Button(role: .destructive) {
                onDelete(session)
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
        }
    }
}

// MARK: - Adjust Start

/// Moves the running fast's start. A future instant is clamped by the picker
/// range, so the manager never sees a negative elapsed time.
struct FastingStartSheet: View {
    @Environment(\.dismiss) private var dismiss

    @State private var startedAt: Date
    private let onSave: (Date) -> Void

    init(startedAt: Date, onSave: @escaping (Date) -> Void) {
        _startedAt = State(initialValue: startedAt)
        self.onSave = onSave
    }

    var body: some View {
        NavigationStack {
            List {
                LedgerScreenHeader(eyebrow: L10n.fasting, title: L10n.fastingAdjustStart) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .padding(.bottom, 10)
                .ledgerBlockRow(top: 16)
                LedgerTimeRow(
                    L10n.fastingStartedAt,
                    selection: $startedAt,
                    in: DateFormatting.entryDateRange.lowerBound ... Date(),
                    displayedComponents: [.date, .hourAndMinute]
                )
                .ledgerListRow()
                Text(L10n.fastingAdjustStartHint)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .ledgerBlockRow(top: 10)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        onSave(min(startedAt, Date()))
                        dismiss()
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                }
            }
        }
        .ledgerSheet()
        .presentationDetents([.medium, .large])
    }
}

// MARK: - Edit History

/// Edits a finished fast: start, end and target. Validates the range itself
/// so the manager only ever stores an end after its start.
struct FastingEditSheet: View {
    @Environment(\.dismiss) private var dismiss

    private let session: FastingSession
    private let onSave: (FastingSession) -> Void
    private let onDelete: () -> Void

    @State private var startedAt: Date
    @State private var endedAt: Date
    @State private var targetHours: Int
    @State private var showDeleteConfirmation = false

    init(session: FastingSession, onSave: @escaping (FastingSession) -> Void, onDelete: @escaping () -> Void) {
        self.session = session
        self.onSave = onSave
        self.onDelete = onDelete
        _startedAt = State(initialValue: session.startedAt)
        _endedAt = State(initialValue: session.endedAt ?? Date())
        _targetHours = State(initialValue: session.targetHours)
    }

    private var isValid: Bool {
        endedAt > startedAt
    }

    var body: some View {
        NavigationStack {
            List {
                LedgerScreenHeader(eyebrow: L10n.fasting, title: L10n.fastingEditFast) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .padding(.bottom, 10)
                .ledgerBlockRow(top: 16)
                FastingEditFields(
                    startedAt: $startedAt,
                    endedAt: $endedAt,
                    targetHours: $targetHours,
                    isValid: isValid,
                    onDelete: { showDeleteConfirmation = true }
                )
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        var updated = session
                        updated.startedAt = startedAt
                        updated.endedAt = endedAt
                        updated.targetHours = targetHours
                        onSave(updated)
                        dismiss()
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(!isValid)
                }
            }
            .confirmationDialog(L10n.delete, isPresented: $showDeleteConfirmation, titleVisibility: .hidden) {
                Button(L10n.delete, role: .destructive) {
                    onDelete()
                    dismiss()
                }
            }
        }
        .ledgerSheet()
    }
}

private struct FastingEditFields: View {
    @Binding var startedAt: Date
    @Binding var endedAt: Date
    @Binding var targetHours: Int
    let isValid: Bool
    let onDelete: () -> Void

    var body: some View {
        LedgerTimeRow(
            L10n.fastingStarted,
            selection: $startedAt,
            in: DateFormatting.entryDateRange.lowerBound ... Date(),
            displayedComponents: [.date, .hourAndMinute]
        )
        .ledgerListRow()
        LedgerTimeRow(
            L10n.fastingEnded,
            selection: $endedAt,
            in: DateFormatting.entryDateRange.lowerBound ... Date(),
            displayedComponents: [.date, .hourAndMinute]
        )
        .ledgerListRow()
        LedgerChoiceRow(
            L10n.fastingTarget,
            selection: $targetHours,
            options: Array(Set([12, 14, 16, 18, 20, 24, 36, 48, targetHours])).sorted(),
            isNumeric: true,
            title: { L10n.fastingTargetHours($0) }
        )
        .ledgerListRow()
        Group {
            if isValid {
                LedgerRow(
                    label: L10n.ledgerBodyDuration,
                    value: FastingFormatting.duration(endedAt.timeIntervalSince(startedAt)),
                    valueColor: Ledger.ink,
                    valueType: .rowValueLarge,
                    showsDivider: false
                )
            } else {
                Text(L10n.fastingInvalidRange)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
                    .padding(.vertical, 10)
            }
        }
        .ledgerBlockRow(top: 4)
        Button(role: .destructive, action: onDelete) {
            Label(L10n.delete, systemImage: "trash")
        }
        .buttonStyle(.ledgerSecondaryWide)
        .ledgerBlockRow(top: 24)
    }
}
