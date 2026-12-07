@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat message layout")
struct ChatMessageLayoutTests {
    private typealias Fixture = ChatEventFixtures

    private static let diary = "Reading the diary"
    private static let foods = "Searching your foods"
    private static let usda = "Searching the USDA nutrient database"
    private static let stopped = "Stopped before it finished. Check the result."
    private static let answerId = ChatEventFixtures.assistantMessageId

    private static func tool(
        _ name: String,
        _ label: String,
        status: String = "ok",
        summary: String? = nil
    ) -> ChatMessagePart {
        ChatMessagePart(
            type: ChatMessagePart.toolType,
            toolUseId: "toolu_\(name)",
            name: name,
            label: label,
            status: status,
            summary: summary
        )
    }

    private static func text(_ text: String) -> ChatMessagePart {
        ChatMessagePart(type: ChatMessagePart.textType, text: text)
    }

    private static func items(
        _ parts: [ChatMessagePart],
        notice: ChatNotice? = nil,
        activity: ChatMessageActivity = .settled
    ) -> [ChatMessageItem] {
        ChatMessageLayout.items(messageId: "m", parts: parts, notice: notice, activity: activity)
    }

    private static func groups(_ items: [ChatMessageItem]) -> [ChatStepGroup] {
        items.compactMap { item -> ChatStepGroup? in
            if case let .steps(group) = item {
                return group
            }
            return nil
        }
    }

    private static func line(
        _ label: String,
        _ count: Int = 1,
        phase: ChatStepPhase = .done,
        failure: String? = nil,
        isWeb: Bool = false
    ) -> ChatStepLine {
        ChatStepLine(label: label, phase: phase, failure: failure, isWeb: isWeb, count: count)
    }

    /// The answer of `transcript` as the conversation screen lays it out.
    private static func layout(_ transcript: ChatTranscript) -> [ChatMessageItem] {
        guard let message = transcript.messages.last else { return [] }
        let activity = ChatMessageActivity.of(message, isLast: true, run: transcript.activeRun)
        return ChatMessageLayout.items(for: message, activity: activity)
    }

    @Test("A single step is one row with nothing to open")
    func singleStep() {
        let items = Self.items([Self.tool("search_foods", Self.foods), Self.text("Found it.")])
        #expect(items == [
            .steps(ChatStepGroup(
                id: "m/steps-0",
                lines: [Self.line(Self.foods)],
                stepCount: 1,
                failedCount: 0,
                isRunning: false,
                label: Self.foods,
                isWeb: false,
                failure: nil
            )),
            .text(index: 1, text: "Found it.")
        ])
        #expect(Self.groups(items).first?.canExpand == false)
        #expect(Self.groups(items).first?.phase == .done)
    }

    @Test("Identical steps in a row merge into one line with their count")
    func manyIdentical() throws {
        let parts = Array(repeating: Self.tool("search_nutrient_database", Self.usda), count: 8)
        let group = try #require(Self.groups(Self.items(parts)).first)
        #expect(group.stepCount == 8)
        #expect(group.lines == [Self.line(Self.usda, 8)])
        #expect(group.canExpand)
        #expect(group.label == Self.usda)
    }

    @Test("Mixed steps are one group; its row names the last step")
    func mixed() throws {
        var parts = [
            Self.tool("list_entries", Self.diary),
            Self.tool("search_foods", Self.foods),
            Self.tool("search_foods", Self.foods)
        ]
        parts += Array(repeating: Self.tool("search_nutrient_database", Self.usda), count: 8)
        parts.append(Self.text("You averaged 128 g of protein."))
        let items = Self.items(parts)
        #expect(items.count == 2)
        let group = try #require(Self.groups(items).first)
        #expect(group.stepCount == 11)
        #expect(group.lines == [Self.line(Self.diary), Self.line(Self.foods, 2), Self.line(Self.usda, 8)])
        #expect(group.label == Self.usda)
        #expect(group.failedCount == 0)
        #expect(!group.isRunning)
        #expect(!group.isWeb)
    }

    @Test("Text splits steps into groups, each keyed by its first part")
    func splitByText() {
        let items = Self.items([
            Self.tool("search_foods", Self.foods),
            Self.text("Let me look that up."),
            Self.tool("search_nutrient_database", Self.usda),
            Self.tool("search_nutrient_database", Self.usda),
            Self.text("Here it is.")
        ])
        #expect(items.map(\.id) == ["m/steps-0", "text-1", "m/steps-2", "text-4"])
        #expect(Self.groups(items).map(\.stepCount) == [1, 2])
        #expect(items[1] == .text(index: 1, text: "Let me look that up."))
        #expect(items[1].partIndex == 1)
        #expect(items[0].partIndex == nil)
    }

    @Test("A group is keyed by the part after the block before it, so a missed part keeps the key")
    func keyAfterMissedPart() {
        let live = Self.items([
            Self.text("Let me check."),
            ChatMessagePart(type: ChatMessagePart.placeholderType),
            Self.tool("search_nutrient_database", Self.usda, status: "running")
        ], activity: .streaming)
        let read = Self.items([
            Self.text("Let me check."),
            Self.tool("search_foods", Self.foods),
            Self.tool("search_nutrient_database", Self.usda)
        ])
        #expect(live.map(\.id) == ["text-0", "m/steps-1"])
        #expect(read.map(\.id) == ["text-0", "m/steps-1"])
    }

    @Test("Placeholders, unknown parts and blank text do not split a group; cards and photos do")
    func invisibleAndVisibleParts() {
        let invisible = Self.items([
            Self.tool("search_foods", Self.foods),
            ChatMessagePart(type: ChatMessagePart.placeholderType),
            ChatMessagePart(type: "thinking", text: "Hmm"),
            Self.text("  \n"),
            ChatMessagePart(type: ChatMessagePart.imageType),
            Self.tool("search_foods", Self.foods)
        ])
        #expect(invisible.map(\.id) == ["m/steps-0"])
        #expect(Self.groups(invisible).first?.lines == [Self.line(Self.foods, 2)])

        let action = ChatMessagePart(
            type: ChatMessagePart.actionType,
            name: "delete_entry",
            label: "Deleting an entry",
            status: ChatActionStatus.pending,
            actionId: "a1"
        )
        let split = Self.items([
            Self.tool("list_entries", Self.diary),
            action,
            Self.tool("delete_entry", "Deleting an entry"),
            ChatMessagePart(type: ChatMessagePart.imageType, url: "/uploads/a.webp"),
            Self.tool("get_daily_status", "Checking the day's totals")
        ])
        #expect(split.map(\.id) == ["m/steps-0", "action-1", "m/steps-2", "image-3", "m/steps-4"])
        #expect(split[1] == .action(index: 1, part: action))
        #expect(split[3] == .image(index: 3, url: "/uploads/a.webp"))
    }

    @Test("A running group names the step under way and counts the steps so far")
    func runningGroup() throws {
        let running = try #require(Self.groups(Self.items([
            Self.tool("search_foods", Self.foods),
            Self.tool("search_nutrient_database", Self.usda),
            Self.tool("search_nutrient_database", Self.usda, status: "running")
        ], activity: .streaming)).first)
        #expect(running.isRunning)
        #expect(running.phase == .running)
        #expect(running.label == Self.usda)
        #expect(running.stepCount == 3)
        #expect(running.lines == [Self.line(Self.foods), Self.line(Self.usda, 2, phase: .running)])

        let parallel = try #require(Self.groups(Self.items([
            Self.tool("search_foods", Self.foods, status: "running"),
            Self.tool("search_nutrient_database", Self.usda)
        ], activity: .streaming)).first)
        #expect(parallel.label == Self.foods)
    }

    @Test("Steps at the end of a streaming answer keep running between two calls")
    func trailingGroupWhileStreaming() {
        let finished = [Self.tool("search_foods", Self.foods), Self.tool("search_nutrient_database", Self.usda)]
        #expect(Self.groups(Self.items(finished, activity: .streaming)).first?.isRunning == true)
        #expect(Self.groups(Self.items(finished, activity: .waiting)).first?.isRunning == false)
        #expect(Self.groups(Self.items(finished, activity: .settled)).first?.isRunning == false)
        let answered = finished + [Self.text("Done.")]
        #expect(Self.groups(Self.items(answered, activity: .streaming)).first?.isRunning == false)
    }

    @Test("A step still marked running only runs while its run is active")
    func runningStepWithoutRun() throws {
        let parts = [
            Self.tool("search_foods", Self.foods),
            Self.tool("search_nutrient_database", Self.usda, status: "running")
        ]
        let cutOff = try #require(Self.groups(Self.items(parts, activity: .settled)).first)
        #expect(!cutOff.isRunning)
        #expect(cutOff.phase == .failed)
        #expect(cutOff.failedCount == 1)
        #expect(cutOff.failure == nil)
        #expect(cutOff.label == Self.usda)
        #expect(cutOff.lines == [Self.line(Self.foods), Self.line(Self.usda, phase: .failed)])

        let waiting = try #require(Self.groups(Self.items(parts, activity: .waiting)).first)
        #expect(waiting.isRunning)
        #expect(waiting.lines == [Self.line(Self.foods), Self.line(Self.usda, phase: .running)])
    }

    @Test("Only the last message, in progress, of an active run streams; a confirmation makes it wait")
    func activityOfMessage() {
        let answer = ChatMessage(id: "m", role: "assistant", status: "in_progress", parts: [])
        let running = ChatRun(id: "r", status: ChatRunStatus.running)
        let queued = ChatRun(id: "r", status: ChatRunStatus.queued)
        let waiting = ChatRun(id: "r", status: ChatRunStatus.awaitingConfirmation)
        let cancelled = ChatRun(id: "r", status: "cancelled")
        #expect(ChatMessageActivity.of(answer, isLast: true, run: running) == .streaming)
        #expect(ChatMessageActivity.of(answer, isLast: true, run: queued) == .streaming)
        #expect(ChatMessageActivity.of(answer, isLast: true, run: waiting) == .waiting)
        #expect(ChatMessageActivity.of(answer, isLast: true, run: cancelled) == .settled)
        #expect(ChatMessageActivity.of(answer, isLast: true, run: nil) == .settled)
        #expect(ChatMessageActivity.of(answer, isLast: false, run: running) == .settled)
        var finished = answer
        finished.status = "completed"
        #expect(ChatMessageActivity.of(finished, isLast: true, run: running) == .settled)
        let named = ChatRun(id: "r", assistantMessageId: "m", status: ChatRunStatus.running)
        let other = ChatRun(id: "r", assistantMessageId: "other", status: ChatRunStatus.running)
        #expect(ChatMessageActivity.of(answer, isLast: false, run: named) == .streaming)
        #expect(ChatMessageActivity.of(answer, isLast: true, run: other) == .settled)
    }

    @Test("A failed step marks the group until a later step of the same tool succeeds; its line stays")
    func failedStep() throws {
        let recovered = try #require(Self.groups(Self.items([
            Self.tool("search_nutrient_database", Self.usda),
            Self.tool("search_nutrient_database", Self.usda, status: "error", summary: "No match for skyr."),
            Self.tool("search_nutrient_database", Self.usda)
        ])).first)
        #expect(recovered.failedCount == 0)
        #expect(recovered.failure == nil)
        #expect(recovered.phase == .done)
        #expect(recovered.lines == [
            Self.line(Self.usda),
            Self.line(Self.usda, phase: .failed, failure: "No match for skyr."),
            Self.line(Self.usda)
        ])

        let parts = [
            Self.tool("search_nutrient_database", Self.usda, status: "error", summary: "No match for skyr."),
            Self.tool("search_foods", Self.foods)
        ]
        let failed = try #require(Self.groups(Self.items(parts)).first)
        #expect(failed.failedCount == 1)
        #expect(failed.failure == "No match for skyr.")
        #expect(failed.phase == .failed)
        #expect(failed.label == Self.usda)
        let working = try #require(Self.groups(Self.items(parts, activity: .streaming)).first)
        #expect(working.phase == .running)
        #expect(working.label == Self.foods)
        #expect(working.failedCount == 1)

        let repeated = try #require(Self.groups(Self.items([
            Self.tool("web_fetch", "Reading a web page", status: "error", summary: "Blocked."),
            Self.tool("web_fetch", "Reading a web page", status: "error", summary: "Blocked."),
            Self.tool("web_fetch", "Reading a web page", status: "error", summary: " ")
        ])).first)
        #expect(repeated.failedCount == 3)
        #expect(repeated.failure == "Blocked.")
        #expect(repeated.isWeb)
        #expect(repeated.lines == [
            Self.line("Reading a web page", 2, phase: .failed, failure: "Blocked.", isWeb: true),
            Self.line("Reading a web page", phase: .failed, isWeb: true)
        ])
    }

    @Test("A step without a label shows its tool name; an unknown status counts as done")
    func labelsAndStatuses() throws {
        let group = try #require(Self.groups(Self.items([
            ChatMessagePart(type: ChatMessagePart.toolType, name: "new_tool", status: "skipped")
        ])).first)
        #expect(group.lines == [Self.line("new_tool")])
        #expect(group.phase == .done)
    }

    @Test("The run's notice comes last, outside every group")
    func noticeLast() {
        let message = ChatMessage(
            id: "m",
            role: "assistant",
            status: "cancelled",
            reason: "user_cancelled",
            parts: [
                Self.tool("search_nutrient_database", Self.usda, status: "error", summary: "Stopped early.")
            ]
        )
        let items = ChatMessageLayout.items(for: message)
        #expect(items.map(\.id) == ["m/steps-0", "notice"])
        #expect(items.last == ChatMessageItem.notice(.stopped))
    }

    @Test("Groups keep their ids through every event, and the stream matches the conversation read back")
    func liveMatchesHistory() throws {
        let read = try Self.history(status: "completed", parts: [
            Self.storedTool("t0", "search_foods", Self.foods, status: "ok"),
            Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "ok"),
            #"{"type":"text","text":"\n\nLogged **150 g** skyr."}"#,
            Self.storedTool("t3", "log_food", "Logging food", status: "ok"),
            #"{"type":"text","text":"Done."}"#
        ])
        var completed = Fixture.event(12, ChatEventType.messageCompleted)
        completed.message = read
        var finished = Fixture.event(13, ChatEventType.runFinished)
        finished.status = "completed"
        let steps = "\(Self.answerId)/steps-0"
        let logSteps = "\(Self.answerId)/steps-3"
        let stream: [(event: ChatEvent, ids: [String])] = [
            (Self.runStarted, []),
            (Fixture.toolStarted(2, part: 0, toolUseId: "t0", name: "search_foods", label: Self.foods), [steps]),
            (Fixture.toolFinished(3, part: 0, toolUseId: "t0", name: "search_foods"), [steps]),
            (Self.lookupStarted, [steps]),
            (Fixture.toolFinished(5, part: 1, toolUseId: "t1", name: "search_nutrient_database"), [steps]),
            (Fixture.textDelta(6, part: 2, "\n\n"), [steps]),
            (Fixture.textDelta(7, part: 2, "Logged **150 g**"), [steps, "text-2"]),
            (Fixture.textDelta(8, part: 2, " skyr."), [steps, "text-2"]),
            (Fixture.toolStarted(9, part: 3, toolUseId: "t3", name: "log_food", label: "Logging food"),
             [steps, "text-2", logSteps]),
            (Fixture.toolFinished(10, part: 3, toolUseId: "t3", name: "log_food"), [steps, "text-2", logSteps]),
            (Fixture.textDelta(11, part: 4, "Done."), [steps, "text-2", logSteps, "text-4"]),
            (completed, [steps, "text-2", logSteps, "text-4"]),
            (finished, [steps, "text-2", logSteps, "text-4"])
        ]
        var transcript = ChatTranscript()
        for (event, ids) in stream {
            _ = transcript.apply(event)
            let items = Self.layout(transcript)
            #expect(items.map(\.id) == ids, "after event \(event.seq)")
            let first = Self.groups(items).first
            switch event.seq {
            case 2 ... 6:
                #expect(first?.isRunning == true, "between calls after event \(event.seq)")
            case 7...:
                #expect(first?.isRunning == false, "after event \(event.seq)")
            default:
                break
            }
            if event.seq == 4 {
                let midRun = try Self.history(status: "in_progress", parts: [
                    Self.storedTool("t0", "search_foods", Self.foods, status: "ok"),
                    Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "running")
                ])
                #expect(items == ChatMessageLayout.items(for: midRun, activity: .streaming))
            }
            if event.seq == 11 {
                var stillRunning = read
                stillRunning.status = "in_progress"
                #expect(items == ChatMessageLayout.items(for: stillRunning, activity: .streaming))
            }
        }
        let live = Self.layout(transcript)
        #expect(transcript.activeRun == nil)
        #expect(live == ChatMessageLayout.items(for: read))
        #expect(Self.groups(live).first?.lines == [Self.line(Self.foods), Self.line(Self.usda)])
    }

    @Test("A stop reads the same live, with or without its message_completed, as read back")
    func stopMatchesHistory() throws {
        let read = try Self.history(status: "cancelled", reason: "user_cancelled", parts: [
            Self.storedTool("t0", "search_foods", Self.foods, status: "ok"),
            Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "error", summary: Self.stopped)
        ])
        var stoppedTool = Fixture.toolFinished(5, part: 1, toolUseId: "t1", name: "search_nutrient_database")
        stoppedTool.status = "error"
        stoppedTool.summary = Self.stopped
        var completed = Fixture.event(6, ChatEventType.messageCompleted)
        completed.message = read
        var finished = Fixture.event(7, ChatEventType.runFinished)
        finished.status = "cancelled"
        finished.reason = "user_cancelled"
        let steps = "\(Self.answerId)/steps-0"
        let stream: [(event: ChatEvent, ids: [String])] = [
            (Self.runStarted, []),
            (Fixture.toolStarted(2, part: 0, toolUseId: "t0", name: "search_foods", label: Self.foods), [steps]),
            (Fixture.toolFinished(3, part: 0, toolUseId: "t0", name: "search_foods"), [steps]),
            (Self.lookupStarted, [steps]),
            (stoppedTool, [steps]),
            (completed, [steps, "notice"]),
            (finished, [steps, "notice"])
        ]
        for keepsCompletion in [true, false] {
            var transcript = ChatTranscript()
            for (event, ids) in stream where keepsCompletion || event.type != ChatEventType.messageCompleted {
                _ = transcript.apply(event)
                let items = Self.layout(transcript)
                #expect(items.map(\.id) == ids, "after event \(event.seq), message_completed \(keepsCompletion)")
                if event.seq == 5 {
                    #expect(Self.groups(items).first?.isRunning == true)
                }
            }
            let live = Self.layout(transcript)
            #expect(live == ChatMessageLayout.items(for: read))
            let group = try #require(Self.groups(live).first)
            #expect(group.phase == .failed)
            #expect(group.label == Self.usda)
            #expect(group.failure == Self.stopped)
            #expect(group.lines == [Self.line(Self.foods), Self.line(Self.usda, phase: .failed, failure: Self.stopped)])
            #expect(live.last == .notice(.stopped))
        }
    }

    @Test("A step left running in a cancelled message reads as failed, live and read back")
    func runningStepInCancelledMessage() throws {
        var finished = Fixture.event(4, ChatEventType.runFinished)
        finished.status = "cancelled"
        finished.reason = "user_cancelled"
        var transcript = ChatTranscript()
        for event in [
            Self.runStarted,
            Fixture.toolStarted(2, part: 0, toolUseId: "t0", name: "search_foods", label: Self.foods),
            Fixture.toolStarted(3, part: 1, toolUseId: "t1", name: "search_nutrient_database", label: Self.usda),
            finished
        ] {
            _ = transcript.apply(event)
        }
        let read = try Self.history(status: "cancelled", reason: "user_cancelled", parts: [
            Self.storedTool("t0", "search_foods", Self.foods, status: "running"),
            Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "running")
        ])
        let live = Self.layout(transcript)
        #expect(live == ChatMessageLayout.items(for: read))
        let group = try #require(Self.groups(live).first)
        #expect(!group.isRunning)
        #expect(group.phase == .failed)
        #expect(group.failedCount == 2)
        #expect(group.lines == [Self.line(Self.foods, phase: .failed), Self.line(Self.usda, phase: .failed)])
    }

    private static var runStarted: ChatEvent {
        var started = Fixture.event(1, ChatEventType.runStarted)
        started.run = Fixture.run(status: ChatRunStatus.running)
        return started
    }

    /// Seq 4: the nutrient database lookup of part 1 starts.
    private static var lookupStarted: ChatEvent {
        Fixture.toolStarted(4, part: 1, toolUseId: "t1", name: "search_nutrient_database", label: usda)
    }

    /// A tool part as the server stores it in a message.
    private static func storedTool(
        _ id: String,
        _ name: String,
        _ label: String,
        status: String,
        summary: String? = nil
    ) -> String {
        let fields = #""toolUseId":"\#(id)","name":"\#(name)","label":"\#(label)","status":"\#(status)""#
        let stored = summary.map { #""\#($0)""# } ?? "null"
        return #"{"type":"tool",\#(fields),"summary":\#(stored),"changed":[],"changes":[]}"#
    }

    private static func history(status: String, reason: String? = nil, parts: [String]) throws -> ChatMessage {
        let id = ChatEventFixtures.assistantMessageId
        let runId = ChatEventFixtures.runId
        let storedReason = reason.map { #""\#($0)""# } ?? "null"
        let json = #"{"id":"\#(id)","role":"assistant","status":"\#(status)","reason":\#(storedReason),"#
            + #""runId":"\#(runId)","parts":[\#(parts.joined(separator: ","))]}"#
        return try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }
}
