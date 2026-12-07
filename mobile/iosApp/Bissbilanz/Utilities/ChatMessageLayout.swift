import Foundation

/// How far a tool step got.
enum ChatStepPhase: Equatable, Sendable {
    case running
    case done
    case failed
}

/// Where the run writing a message stands, as the transcript knows it.
enum ChatMessageActivity: Equatable, Sendable {
    /// No active run writes the message: a step still marked running was cut
    /// off (a stop whose last events never came, a run that died).
    case settled
    /// The run waits for a confirmation; the answer so far is finished.
    case waiting
    /// The run is writing the message now.
    case streaming

    /// The answer, in progress, of a run that is still active: the one the
    /// run names, or the last message while it names none yet.
    static func of(_ message: ChatMessage, isLast: Bool, run: ChatRun?) -> ChatMessageActivity {
        guard message.isInProgress, let run, run.isActive,
              run.assistantMessageId.map({ $0 == message.id }) ?? isLast
        else { return .settled }
        return run.status == ChatRunStatus.awaitingConfirmation ? .waiting : .streaming
    }
}

/// Consecutive steps with the same label and outcome as one line
/// ("Searching the USDA nutrient database ×8"). `failure` is the server's
/// message for a failed step, the only detail a step carries.
struct ChatStepLine: Equatable, Sendable {
    let label: String
    var phase: ChatStepPhase
    let failure: String?
    let isWeb: Bool
    var count: Int
}

/// The tool steps between two blocks of an answer, shown as one row that
/// opens into its lines.
struct ChatStepGroup: Equatable, Sendable, Identifiable {
    /// The message id and the index of the group's first part: the same for
    /// the live stream and the conversation read back later.
    let id: String
    var lines: [ChatStepLine]
    var stepCount: Int
    /// Failed steps that no later step of the same tool made good.
    var failedCount: Int
    var isRunning: Bool
    /// What the closed row names (see `ChatMessageLayout.group`).
    var label: String
    /// Every step is a web search or a page fetch.
    var isWeb: Bool
    /// The message of the last failure no later step made good that has one.
    var failure: String?

    /// A single step has nothing to open.
    var canExpand: Bool {
        stepCount > 1
    }

    var phase: ChatStepPhase {
        if isRunning { return .running }
        return failedCount > 0 ? .failed : .done
    }
}

/// One block of an assistant message as the transcript shows it.
enum ChatMessageItem: Equatable, Sendable, Identifiable {
    case text(index: Int, text: String)
    case steps(ChatStepGroup)
    case action(index: Int, part: ChatMessagePart)
    case image(index: Int, url: String)
    case notice(ChatNotice)

    var id: String {
        switch self {
        case let .text(index, _): "text-\(index)"
        case let .steps(group): group.id
        case let .action(index, _): "action-\(index)"
        case let .image(index, _): "image-\(index)"
        case .notice: "notice"
        }
    }

    /// The part a text, action or image comes from.
    var partIndex: Int? {
        switch self {
        case let .text(index, _), let .action(index, _), let .image(index, _): index
        case .steps, .notice: nil
        }
    }
}

/// An assistant message's parts as the blocks the transcript draws: every run
/// of tool steps between two other blocks (text, a confirmation card, a photo)
/// folds into one step group, the run's notice comes last. Placeholders, parts
/// of unknown types and blank text draw nothing, so they do not split a group.
/// A group is keyed by the first part after the block before it, so a part
/// the stream missed (a placeholder where the stored answer has a step) keeps
/// the key. A group at the end of an answer that is still streaming counts as
/// running between two calls too, so its row neither flickers nor changes
/// height. The rule is shared with Android: `tests/fixtures/shared/chat-steps.json`.
enum ChatMessageLayout {
    static let webToolNames: Set<String> = ["web_search", "web_fetch"]

    /// A message no longer in progress is settled, whatever its run.
    static func items(for message: ChatMessage, activity: ChatMessageActivity = .settled) -> [ChatMessageItem] {
        items(
            messageId: message.id,
            parts: message.parts,
            notice: ChatNotice.forMessage(status: message.status, reason: message.reason),
            activity: message.isInProgress ? activity : .settled
        )
    }

    static func items(
        messageId: String,
        parts: [ChatMessagePart],
        notice: ChatNotice?,
        activity: ChatMessageActivity
    ) -> [ChatMessageItem] {
        var items: [ChatMessageItem] = []
        var steps: [ChatMessagePart] = []
        var start = 0
        for (index, part) in parts.enumerated() {
            let item: ChatMessageItem
            switch part.type {
            case ChatMessagePart.toolType:
                steps.append(part)
                continue
            case ChatMessagePart.textType:
                guard let text = part.text, !isBlank(text) else { continue }
                item = .text(index: index, text: text)
            case ChatMessagePart.actionType:
                item = .action(index: index, part: part)
            case ChatMessagePart.imageType:
                guard let url = part.url else { continue }
                item = .image(index: index, url: url)
            default:
                continue
            }
            if !steps.isEmpty {
                let id = "\(messageId)/steps-\(start)"
                items.append(.steps(group(id: id, steps: steps, activity: activity, isTrailing: false)))
                steps = []
            }
            items.append(item)
            start = index + 1
        }
        if !steps.isEmpty {
            let id = "\(messageId)/steps-\(start)"
            items.append(.steps(group(id: id, steps: steps, activity: activity, isTrailing: true)))
        }
        if let notice {
            items.append(.notice(notice))
        }
        return items
    }

    /// A step still marked running only runs while its run is active.
    static func phase(of part: ChatMessagePart, activity: ChatMessageActivity) -> ChatStepPhase {
        switch part.status {
        case "running"?: activity == .settled ? .failed : .running
        case "error"?: .failed
        default: .done
        }
    }

    /// The row names the step under way, else, while the answer streams, the
    /// last one, else the last failure no later step made good, else the last.
    private static func group(
        id: String,
        steps: [ChatMessagePart],
        activity: ChatMessageActivity,
        isTrailing: Bool
    ) -> ChatStepGroup {
        var lines: [ChatStepLine] = []
        var failures: [(tool: String, label: String, message: String?)] = []
        var runningLabel: String?
        var isWeb = true
        for step in steps {
            let stepPhase = Self.phase(of: step, activity: activity)
            let label = step.label ?? step.name ?? ""
            let tool = step.name ?? label
            let message = stepPhase == .failed ? nonBlank(step.summary) : nil
            let stepIsWeb = webToolNames.contains(step.name ?? "")
            isWeb = isWeb && stepIsWeb
            switch stepPhase {
            case .running:
                runningLabel = label
            case .done:
                failures.removeAll { $0.tool == tool }
            case .failed:
                failures.append((tool: tool, label: label, message: message))
            }
            if var last = lines.last, last.label == label, (last.phase == .failed) == (stepPhase == .failed),
               last.failure == message
            {
                last.count += 1
                if stepPhase == .running {
                    last.phase = .running
                }
                lines[lines.count - 1] = last
            } else {
                lines.append(ChatStepLine(
                    label: label,
                    phase: stepPhase,
                    failure: message,
                    isWeb: stepIsWeb,
                    count: 1
                ))
            }
        }
        let lastLabel = steps.last.map { $0.label ?? $0.name ?? "" } ?? ""
        let isWorking = isTrailing && activity == .streaming
        return ChatStepGroup(
            id: id,
            lines: lines,
            stepCount: steps.count,
            failedCount: failures.count,
            isRunning: isWorking || runningLabel != nil,
            label: runningLabel ?? (isWorking ? lastLabel : failures.last?.label ?? lastLabel),
            isWeb: isWeb,
            failure: failures.last { $0.message != nil }?.message
        )
    }

    private static func isBlank(_ text: String) -> Bool {
        text.allSatisfy(\.isWhitespace)
    }

    private static func nonBlank(_ text: String?) -> String? {
        guard let text, !isBlank(text) else { return nil }
        return text
    }
}
