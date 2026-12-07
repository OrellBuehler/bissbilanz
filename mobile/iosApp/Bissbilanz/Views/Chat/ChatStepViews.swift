import SwiftUI

/// The tool steps between two blocks of an answer as one quiet row: the step
/// under way (or the last one) with its status mark, and for more than one
/// step their count in mono and a chevron. A tap opens the steps in order,
/// identical neighbours merged ("×8"); a failed step keeps its warning mark
/// and message. One view from the first step on, so the spinner runs on when
/// a second step makes the row openable; the closed row keeps its height
/// while steps arrive (a failure's message joins it once the steps are done),
/// and its touch target reaches into the gaps around it.
struct ChatStepGroupView: View {
    let group: ChatStepGroup
    @Binding var isExpanded: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button {
                guard group.canExpand else { return }
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { isExpanded.toggle() }
            } label: {
                ChatStepGroupHeader(group: group, isExpanded: isOpen)
            }
            .buttonStyle(.ledgerPress)
            .allowsHitTesting(group.canExpand)
            .padding(.vertical, -ChatStepGroupHeader.reach)
            .accessibilityLabel(spokenLabel)
            .accessibilityValue(spokenValue)
            .accessibilityHint(group.canExpand ? (isExpanded ? L10n.collapse : L10n.expand) : "")
            .accessibilityRemoveTraits(group.canExpand ? [] : .isButton)
            if isOpen {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(group.lines.enumerated()), id: \.offset) { _, line in
                        ChatStepLineView(line: line)
                    }
                }
                .padding(.leading, ChatStepGroupHeader.labelInset)
                .transition(.opacity)
            } else if !group.isRunning, let failure = group.failure {
                ChatStepFailure(text: failure)
                    .accessibilityHidden(!group.canExpand)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var isOpen: Bool {
        isExpanded && group.canExpand
    }

    private var spokenValue: String {
        guard group.canExpand else { return group.failure ?? "" }
        return isExpanded ? L10n.chatStepsExpanded : L10n.chatStepsCollapsed
    }

    private var spokenLabel: String {
        guard group.canExpand else { return group.label + ", " + ChatStepText.phase(group.phase) }
        var parts = [group.label, L10n.chatSteps(group.stepCount)]
        switch group.phase {
        case .running:
            parts.append(L10n.chatToolRunning)
        case .failed:
            parts.append(L10n.chatStepsFailed(group.failedCount))
        case .done:
            parts.append(L10n.chatToolDone)
        }
        return parts.joined(separator: ", ")
    }
}

/// The group's one line: mark, label (one line, so a new step never changes
/// its height), and for more than one step the count and the chevron, which
/// points down while the steps are open.
private struct ChatStepGroupHeader: View {
    let group: ChatStepGroup
    let isExpanded: Bool

    /// How far the touch target reaches above and below the visible row.
    static let reach: CGFloat = 10
    /// Where the label starts: the mark's width and the gap after it.
    static let labelInset: CGFloat = 24

    var body: some View {
        HStack(spacing: 8) {
            ChatStepMark(phase: group.phase, isWeb: group.isWeb)
            Text(group.label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            if group.canExpand {
                Text(L10n.chatSteps(group.stepCount))
                    .ledgerType(.metaLarge)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .fixedSize()
                Image(systemName: "chevron.down")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .rotationEffect(.degrees(isExpanded ? 0 : -90))
                    .accessibilityHidden(true)
            }
        }
        .frame(minHeight: Ledger.Metric.touchTarget)
        .contentShape(Rectangle())
    }
}

/// One line of an open group: mark, label, and "×8" when the same step ran
/// several times in a row; a failed one with the server's message under it.
private struct ChatStepLineView: View {
    let line: ChatStepLine

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) {
                ChatStepMark(phase: line.phase, isWeb: line.isWeb)
                Text(line.label)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                if line.count > 1 {
                    Text(verbatim: "×\(line.count)")
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.tertiary)
                        .fixedSize()
                }
            }
            if let failure = line.failure {
                ChatStepFailure(text: failure)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenLabel)
        .accessibilityValue(line.failure ?? "")
    }

    private var spokenLabel: String {
        var parts = [line.label]
        if line.count > 1 {
            parts.append(L10n.chatStepTimes(line.count))
        }
        parts.append(ChatStepText.phase(line.phase))
        return parts.joined(separator: ", ")
    }
}

/// A failed step's message, under its label.
private struct ChatStepFailure: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, ChatStepGroupHeader.labelInset)
    }
}

/// A step's status: the small spinner while it runs, a quiet check (a globe
/// for web searches and page fetches) once done, a warning mark when it
/// failed.
private struct ChatStepMark: View {
    let phase: ChatStepPhase
    let isWeb: Bool

    @Environment(\.chatStepSpinnerIsStill) private var spinnerIsStill

    var body: some View {
        Group {
            switch phase {
            case .running:
                if spinnerIsStill {
                    Image(systemName: "progress.indicator")
                        .font(.ledger(.footnote, weight: .medium))
                        .foregroundStyle(Ledger.secondary)
                } else {
                    ProgressView()
                        .controlSize(.mini)
                }
            case .done:
                Image(systemName: isWeb ? "globe" : "checkmark.circle")
                    .font(.ledger(.footnote, weight: .medium))
                    .foregroundStyle(Ledger.tertiary)
            case .failed:
                Image(systemName: "exclamationmark.triangle")
                    .font(.ledger(.footnote, weight: .medium))
                    .foregroundStyle(Ledger.warning)
            }
        }
        .frame(width: 16, height: 16)
        .accessibilityHidden(true)
    }
}

enum ChatStepText {
    static func phase(_ phase: ChatStepPhase) -> String {
        switch phase {
        case .running: L10n.chatToolRunning
        case .done: L10n.chatToolDone
        case .failed: L10n.chatToolFailed
        }
    }
}

private struct ChatStepSpinnerIsStillKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Draws a running step's spinner as the still symbol of one, for the
    /// snapshot tests: the spinner itself never comes to rest.
    var chatStepSpinnerIsStill: Bool {
        get { self[ChatStepSpinnerIsStillKey.self] }
        set { self[ChatStepSpinnerIsStillKey.self] = newValue }
    }
}
