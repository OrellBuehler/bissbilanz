import Foundation

/// How far a tool step got.
enum ChatStepPhase: Equatable, Sendable {
    case running
    case done
    case failed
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
    var failedCount: Int
    var isRunning: Bool
    /// The step under way while the group runs, else the last one.
    var label: String
    /// Every step is a web search or a page fetch.
    var isWeb: Bool
    /// The message of the last failed step.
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
/// A group at the end of an answer that is still streaming counts as running
/// between two calls too, so its row neither flickers nor changes height.
enum ChatMessageLayout {
    static let webToolNames: Set<String> = ["web_search", "web_fetch"]

    static func items(for message: ChatMessage, isStreaming: Bool = false) -> [ChatMessageItem] {
        items(
            messageId: message.id,
            parts: message.parts,
            notice: ChatNotice.forMessage(status: message.status, reason: message.reason),
            isStreaming: isStreaming
        )
    }

    static func items(
        messageId: String,
        parts: [ChatMessagePart],
        notice: ChatNotice?,
        isStreaming: Bool
    ) -> [ChatMessageItem] {
        var items: [ChatMessageItem] = []
        var steps: [(index: Int, part: ChatMessagePart)] = []
        for (index, part) in parts.enumerated() {
            let item: ChatMessageItem
            switch part.type {
            case ChatMessagePart.toolType:
                steps.append((index: index, part: part))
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
                items.append(.steps(group(messageId: messageId, steps: steps, isTrailing: false)))
                steps = []
            }
            items.append(item)
        }
        if !steps.isEmpty {
            items.append(.steps(group(messageId: messageId, steps: steps, isTrailing: isStreaming)))
        }
        if let notice {
            items.append(.notice(notice))
        }
        return items
    }

    static func phase(of part: ChatMessagePart) -> ChatStepPhase {
        switch part.status {
        case "running"?: .running
        case "error"?: .failed
        default: .done
        }
    }

    private static func group(
        messageId: String,
        steps: [(index: Int, part: ChatMessagePart)],
        isTrailing: Bool
    ) -> ChatStepGroup {
        var lines: [ChatStepLine] = []
        var failedCount = 0
        var failure: String?
        var runningLabel: String?
        var isWeb = true
        for step in steps {
            let stepPhase = Self.phase(of: step.part)
            let label = step.part.label ?? step.part.name ?? ""
            let message = stepPhase == .failed ? nonBlank(step.part.summary) : nil
            let stepIsWeb = webToolNames.contains(step.part.name ?? "")
            isWeb = isWeb && stepIsWeb
            if stepPhase == .failed {
                failedCount += 1
                failure = message ?? failure
            }
            if stepPhase == .running {
                runningLabel = label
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
        let lastLabel = steps.last.map { $0.part.label ?? $0.part.name ?? "" } ?? ""
        return ChatStepGroup(
            id: "\(messageId)/steps-\(steps.first?.index ?? 0)",
            lines: lines,
            stepCount: steps.count,
            failedCount: failedCount,
            isRunning: isTrailing || runningLabel != nil,
            label: runningLabel ?? lastLabel,
            isWeb: isWeb,
            failure: failure
        )
    }

    private static func isBlank(_ text: String) -> Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private static func nonBlank(_ text: String?) -> String? {
        guard let text, !isBlank(text) else { return nil }
        return text
    }
}
