@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat message layout")
struct ChatMessageLayoutTests {
    private static let diary = "Reading the diary"
    private static let foods = "Searching your foods"
    private static let usda = "Searching the USDA nutrient database"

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
        isStreaming: Bool = false
    ) -> [ChatMessageItem] {
        ChatMessageLayout.items(messageId: "m", parts: parts, notice: notice, isStreaming: isStreaming)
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
        ])).first)
        #expect(running.isRunning)
        #expect(running.phase == .running)
        #expect(running.label == Self.usda)
        #expect(running.stepCount == 3)
        #expect(running.lines == [Self.line(Self.foods), Self.line(Self.usda, 2, phase: .running)])

        let parallel = try #require(Self.groups(Self.items([
            Self.tool("search_foods", Self.foods, status: "running"),
            Self.tool("search_nutrient_database", Self.usda)
        ])).first)
        #expect(parallel.label == Self.foods)
    }

    @Test("Steps at the end of a streaming answer keep running between two calls")
    func trailingGroupWhileStreaming() {
        let finished = [Self.tool("search_foods", Self.foods), Self.tool("search_nutrient_database", Self.usda)]
        #expect(Self.groups(Self.items(finished, isStreaming: true)).first?.isRunning == true)
        #expect(Self.groups(Self.items(finished, isStreaming: false)).first?.isRunning == false)
        #expect(Self.groups(Self.items(finished + [Self.text("Done.")], isStreaming: true)).first?.isRunning == false)
    }

    @Test("A failed step keeps its message and marks the group")
    func failedStep() throws {
        let group = try #require(Self.groups(Self.items([
            Self.tool("search_nutrient_database", Self.usda),
            Self.tool("search_nutrient_database", Self.usda, status: "error", summary: "No match for skyr."),
            Self.tool("search_nutrient_database", Self.usda)
        ])).first)
        #expect(group.failedCount == 1)
        #expect(group.failure == "No match for skyr.")
        #expect(group.phase == .failed)
        #expect(group.lines == [
            Self.line(Self.usda),
            Self.line(Self.usda, phase: .failed, failure: "No match for skyr."),
            Self.line(Self.usda)
        ])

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

    @Test("The live stream and the conversation read back give the same rows")
    func liveMatchesHistory() throws {
        typealias Fixture = ChatEventFixtures
        var transcript = ChatTranscript()
        let events: [ChatEvent] = [
            Fixture.toolStarted(1, part: 0, toolUseId: "t0", name: "search_foods", label: Self.foods),
            Fixture.toolFinished(2, part: 0, toolUseId: "t0", name: "search_foods"),
            Fixture.toolStarted(3, part: 1, toolUseId: "t1", name: "search_nutrient_database", label: Self.usda),
            Fixture.toolFinished(4, part: 1, toolUseId: "t1", name: "search_nutrient_database"),
            Fixture.toolStarted(5, part: 2, toolUseId: "t2", name: "search_nutrient_database", label: Self.usda),
            Fixture.toolFinished(6, part: 2, toolUseId: "t2", name: "search_nutrient_database"),
            Fixture.textDelta(7, part: 3, "Logged **150 g**"),
            Fixture.textDelta(8, part: 3, " skyr."),
            Fixture.toolStarted(9, part: 4, toolUseId: "t4", name: "log_food", label: "Logging food"),
            Fixture.toolFinished(10, part: 4, toolUseId: "t4", name: "log_food")
        ]
        for event in events.prefix(5) {
            _ = transcript.apply(event)
        }
        let midRun = try #require(transcript.messages.first)
        let midRunRead = try Self.history(status: "in_progress", parts: [
            Self.storedTool("t0", "search_foods", Self.foods, status: "ok"),
            Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "ok"),
            Self.storedTool("t2", "search_nutrient_database", Self.usda, status: "running")
        ])
        #expect(ChatMessageLayout.items(for: midRun, isStreaming: true)
            == ChatMessageLayout.items(for: midRunRead, isStreaming: true))

        for event in events.dropFirst(5) {
            _ = transcript.apply(event)
        }
        let live = try #require(transcript.messages.first)
        let read = try Self.history(status: "completed", parts: [
            Self.storedTool("t0", "search_foods", Self.foods, status: "ok"),
            Self.storedTool("t1", "search_nutrient_database", Self.usda, status: "ok"),
            Self.storedTool("t2", "search_nutrient_database", Self.usda, status: "ok"),
            #"{"type":"text","text":"Logged **150 g** skyr."}"#,
            Self.storedTool("t4", "log_food", "Logging food", status: "ok")
        ])
        let liveItems = ChatMessageLayout.items(for: live)
        #expect(liveItems == ChatMessageLayout.items(for: read))
        let messageId = Fixture.assistantMessageId
        #expect(liveItems.map(\.id) == ["\(messageId)/steps-0", "text-3", "\(messageId)/steps-4"])
        #expect(Self.groups(liveItems).first?.lines == [Self.line(Self.foods), Self.line(Self.usda, 2)])
    }

    /// A tool part as the server stores it in a message.
    private static func storedTool(_ id: String, _ name: String, _ label: String, status: String) -> String {
        let fields = #""toolUseId":"\#(id)","name":"\#(name)","label":"\#(label)","status":"\#(status)""#
        return #"{"type":"tool",\#(fields),"summary":null,"changed":[],"changes":[]}"#
    }

    private static func history(status: String, parts: [String]) throws -> ChatMessage {
        let id = ChatEventFixtures.assistantMessageId
        let runId = ChatEventFixtures.runId
        let json = #"{"id":"\#(id)","role":"assistant","status":"\#(status)","reason":null,"runId":"\#(runId)","#
            + #""parts":[\#(parts.joined(separator: ","))]}"#
        return try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }
}
