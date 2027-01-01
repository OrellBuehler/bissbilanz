import SwiftUI

struct AiTasksView: View {
    @Environment(AiTaskStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    /// True when pushed (from Settings) or the root of a sheet (a
    /// notification); false as a tab root.
    @Environment(\.isPresented) private var isPresented

    @State private var isLoading = true
    @State private var error: Error?
    @State private var selectedFilter: Filter = .open
    /// Set by a tap on the filter, until the list goes off screen. As a tab
    /// root this view's state lives for the whole run, so the next visit
    /// again opens on the filter with news.
    @State private var hasChosenFilter = false
    @State private var isOnScreen = false
    @State private var wasBackgrounded = false
    @State private var errorMessage: String?
    @State private var proposalNotice: String?
    /// `AiTaskProcessor` review-first results waiting for the user to confirm
    /// them — reloaded from disk alongside every `store.refresh()`, which by
    /// the time it returns has already given the processor a chance to run
    /// (see `AiTaskStore.onRefreshed`).
    @State private var readyForReviewDrafts: [ProcessedAiTaskDraft] = []
    @State private var selectedDraftForReview: ProcessedAiTaskDraft?
    @State private var editingTask: AiTask?
    /// Task rows the list has on screen right now.
    @State private var onScreenTaskIds: Set<String> = []
    /// Tells whether anything is presented over the list.
    @State private var coverProbe = PresentationCoverProbe()

    private enum Filter: Int, CaseIterable, Identifiable {
        case open
        case completed
        case dismissed

        var id: Int { rawValue }

        var label: String {
            switch self {
            case .open: L10n.aiTasksFilterOpen
            case .completed: L10n.aiTasksFilterCompleted
            case .dismissed: L10n.aiTasksFilterDismissed
            }
        }

        var emptyMessage: String {
            switch self {
            case .open: L10n.aiTasksEmptyOpen
            case .completed: L10n.aiTasksEmptyCompleted
            case .dismissed: L10n.aiTasksEmptyDismissed
            }
        }

        var status: String {
            switch self {
            case .open: "pending"
            case .completed: "completed"
            case .dismissed: "dismissed"
            }
        }
    }

    /// Also while the list is a saved copy, until the server answers.
    private var shouldPoll: Bool {
        (store.hasActiveClaudeWork || store.isOutOfReach) && scenePhase == .active
    }

    /// Claude's unread answers in rows that are on screen, with the scene
    /// active and none of this view's own sheets or alerts up. Anything else
    /// presented over the list is checked by `coverProbe` before marking.
    private var markableReplyIds: [String] {
        guard scenePhase == .active, !isLoading, error == nil,
              editingTask == nil, selectedDraftForReview == nil,
              errorMessage == nil, proposalNotice == nil
        else { return [] }
        let onScreen = visibleTasks.filter { onScreenTaskIds.contains($0.id) }
        return AiTaskThreadChanges.unreadReplyIds(in: onScreen)
    }

    private static let pollInterval = Duration.seconds(10)

    private var visibleTasks: [AiTask] {
        store.tasks.filter { $0.status == selectedFilter.status }
    }

    private var visibleUploads: [PendingAiTaskUpload] {
        selectedFilter == .open ? store.pendingUploads : []
    }

    /// Only a draft whose task is still `pending` server-side — a stale draft
    /// left behind after the task was resolved elsewhere (another device, or
    /// the MCP assistant, before the user routed tasks to this iPhone) has no
    /// task left to confirm.
    private var visibleDrafts: [ProcessedAiTaskDraft] {
        guard selectedFilter == .open else { return [] }
        let pendingTaskIds = Set(store.tasks.filter { $0.status == "pending" }.map(\.id))
        return readyForReviewDrafts.filter { pendingTaskIds.contains($0.taskId) }
    }

    /// Only a tap counts as the user's choice; `load()` switching to the
    /// filter with news does not.
    private var filterBinding: Binding<Filter> {
        Binding(
            get: { selectedFilter },
            set: { newValue in
                selectedFilter = newValue
                hasChosenFilter = true
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 14) {
                if !isPresented {
                    LedgerScreenHeader(title: L10n.aiTasks)
                }
                LedgerUnderlineTabs(selection: filterBinding, tabs: Filter.allCases) { $0.label }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, isPresented ? 12 : 8)

            content
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        // As a tab the screen draws its own header; pushed from Settings or
        // opened from a notification it keeps the bar, with the title, for
        // the way back.
        .navigationTitle(L10n.aiTasks)
        .ledgerNavigationBar(isRoot: !isPresented)
        .refreshable { await load() }
        .task { await load() }
        .onAppear { isOnScreen = true }
        .onDisappear {
            isOnScreen = false
            hasChosenFilter = false
        }
        // Coming back to the app with the list showing (a tab stays put) reads
        // what arrived meanwhile, as opening the list would.
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                wasBackgrounded = true
            } else if phase == .active, wasBackgrounded {
                wasBackgrounded = false
                guard isOnScreen else { return }
                Task { await load() }
            }
        }
        .task(id: shouldPoll) {
            guard shouldPoll else { return }
            await pollWhileClaudeWorks()
        }
        // Showing an answer is what reads it: once its row is on screen and
        // nothing — the photo viewer, an alert, a sheet from elsewhere — is
        // over the list. Only the waiting belongs to this task; the store
        // sends the acknowledgement in a task of its own.
        .task(id: markableReplyIds) {
            let ids = markableReplyIds
            guard !ids.isEmpty else { return }
            while coverProbe.isCovered {
                // The sleep only throws on cancellation (the ids changed or
                // the list went away), which the check below acts on.
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
            }
            store.markRepliesRead(ids: ids)
        }
        .sheet(item: $selectedDraftForReview) { draft in
            NavigationStack {
                AIMealReviewView(
                    estimate: MealEstimate(items: draft.items, source: draft.source),
                    date: draft.date,
                    mealType: draft.mealType ?? MealTiming.mealForCurrentTime(),
                    eatenAt: draft.eatenAt,
                    taskContext: AiTaskReviewContext(
                        taskId: draft.taskId,
                        pendingFoods: draft.pendingFoods,
                        source: draft.source,
                        clientEditedAt: store.tasks.first(where: { $0.id == draft.taskId })?.updatedAt
                    )
                ) { _ in
                    AiTaskDraftDisk.remove(taskId: draft.taskId)
                    readyForReviewDrafts.removeAll { $0.taskId == draft.taskId }
                    // Not a `store.refresh()`: the queued `.completeAiTask` op
                    // this just enqueued may not have uploaded yet, so the
                    // server would still answer "pending" — which would make
                    // `AiTaskProcessor` try to process this same task again.
                    // Dropping it from the in-memory list directly avoids
                    // that race; a later refresh picks up the real outcome.
                    store.markResolvedLocally(id: draft.taskId)
                    selectedDraftForReview = nil
                }
                .ledgerToolbarItems {
                    Button(L10n.close) { selectedDraftForReview = nil }
                        .buttonStyle(.ledgerQuiet)
                } trailing: {
                    EmptyView()
                }
            }
            .ledgerSheet()
        }
        .sheet(item: $editingTask) { task in
            AiTaskEditSheet(task: task) {
                // The edit changed the description/photos/date/meal/time a
                // review-first draft was built from — `AiTaskStore.edit`
                // already dropped the stale draft from disk, so drop it here
                // too rather than waiting for the next `load()` to notice.
                readyForReviewDrafts.removeAll { $0.taskId == task.id }
            }
            .ledgerSheet()
        }
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .alert(
            L10n.aiTasks,
            isPresented: .init(get: { proposalNotice != nil }, set: { if !$0 { proposalNotice = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let proposalNotice { Text(proposalNotice) }
        }
    }

    @ViewBuilder
    private var content: some View {
        if isLoading, store.tasks.isEmpty, store.pendingUploads.isEmpty {
            LoadingView()
        } else if let error, store.pendingUploads.isEmpty {
            ErrorView(error: error) { Task { await load() } }
        } else if visibleTasks.isEmpty, visibleUploads.isEmpty, visibleDrafts.isEmpty {
            LedgerEmptyState(title: L10n.aiTasks, message: selectedFilter.emptyMessage)
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
        } else {
            taskList
        }
    }

    private var taskList: some View {
        List {
            if store.isOutOfReach, !store.tasks.isEmpty {
                LedgerFormNote(L10n.offlineSavedCopy, systemImage: "icloud.slash")
                    .ledgerListRow(top: 12, bottom: 12)
            }
            ForEach(visibleDrafts) { draft in
                Button {
                    selectedDraftForReview = draft
                } label: {
                    ReadyForReviewRow(draft: draft)
                }
                .buttonStyle(.ledgerPress)
                .ledgerListRow(top: 14, bottom: 14)
            }
            ForEach(visibleUploads) { upload in
                PendingUploadRow(upload: upload)
                    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                        Button(role: .destructive) {
                            store.discardUpload(id: upload.id)
                        } label: {
                            Label(L10n.discard, systemImage: "trash")
                        }
                        .tint(LedgerSwipe.destructive)
                    }
                    .ledgerListRow(top: 14, bottom: 14)
            }
            ForEach(visibleTasks) { task in
                AiTaskRow(
                    task: task,
                    claudeState: AiTaskClaudeState.display(for: task),
                    isWaiting: store.hasWaitingChange(task.id),
                    onEdit: editHandler(for: task),
                    onProposalNotice: { proposalNotice = $0 }
                )
                .onAppear { _ = onScreenTaskIds.insert(task.id) }
                .onDisappear { _ = onScreenTaskIds.remove(task.id) }
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    Button(role: .destructive) {
                        Task { await delete(task) }
                    } label: {
                        Label(L10n.delete, systemImage: "trash")
                    }
                    .tint(LedgerSwipe.destructive)
                    if task.status == "pending" {
                        Button {
                            editingTask = task
                        } label: {
                            Label(L10n.edit, systemImage: "pencil")
                        }
                        .tint(LedgerSwipe.neutral)
                    }
                }
                .ledgerListRow(top: 16, bottom: 16)
            }
        }
        .ledgerList()
        // The reply box sits in a row; on a small phone the keyboard
        // must be easy to get rid of again.
        .keyboardDismissable()
        .background(PresentationCoverProbeView(probe: coverProbe))
    }

    /// Opens the edit sheet for an open task, or nothing for a resolved one —
    /// completed/dismissed tasks stay read-only.
    private func editHandler(for task: AiTask) -> (() -> Void)? {
        guard task.status == "pending" else { return nil }
        return { editingTask = task }
    }

    private func delete(_ task: AiTask) async {
        switch await store.delete(id: task.id) {
        case .done, .waiting: break
        case .conflict: errorMessage = L10n.offlineTaskChanged
        case .failed: errorMessage = L10n.somethingWentWrong
        }
    }

    /// While Claude works on a pending task or a correction, or the list is a
    /// saved copy, re-reads it every `pollInterval`. SwiftUI cancels this task
    /// when the view disappears and restarts it when `shouldPoll` flips (Claude
    /// work starts or ends, the server answers again, or the scene leaves the
    /// active phase).
    private func pollWhileClaudeWorks() async {
        while !Task.isCancelled, store.hasActiveClaudeWork || store.isOutOfReach {
            try? await Task.sleep(for: Self.pollInterval)
            guard !Task.isCancelled else { return }
            do {
                try await store.pollRefresh()
                if !store.isOutOfReach {
                    error = nil
                }
                readyForReviewDrafts = AiTaskDraftDisk.loadAll()
                await store.acknowledgeAll(quiet: true)
                // Also retries answers an earlier acknowledgement failed on.
                if !coverProbe.isCovered {
                    store.markRepliesRead(ids: markableReplyIds)
                }
            } catch {
                if Task.isCancelled { return }
                ErrorReporter.addBreadcrumb(
                    "AI task poll failed",
                    category: "ai-task",
                    level: .warning,
                    data: ["reason": ErrorReporter.reason(for: error)]
                )
            }
        }
    }

    private func load() async {
        error = nil
        isLoading = store.tasks.isEmpty
        await AiTaskNotifier.requestAuthorizationIfNeeded()
        do {
            try await store.refresh()
            readyForReviewDrafts = AiTaskDraftDisk.loadAll()
            // Show the tab holding what the user came here for. Arriving from a
            // dismissal or answer notification would otherwise land on Open,
            // which cannot contain the task they just tapped. A failed upload
            // only shows under Open.
            let newsStatus = AiTaskThreadChanges.statusWithNews(in: store.tasks)
                ?? (store.hasFailedUploads ? Filter.open.status : nil)
            if !hasChosenFilter,
               let status = newsStatus,
               let filter = Filter.allCases.first(where: { $0.status == status })
            {
                selectedFilter = filter
            }
            // Opening the list is what marks the outcomes as read — posting a
            // notification does not, so the user's other devices still get to tell them.
            await store.acknowledgeAll()
        } catch {
            if store.tasks.isEmpty { self.error = error }
            readyForReviewDrafts = AiTaskDraftDisk.loadAll()
        }
        isLoading = false
    }
}

/// A meal still on its way to the server, one that waits until it can be
/// reached, or one it refused, which can be sent again without re-entering
/// anything.
private struct PendingUploadRow: View {
    @Environment(AiTaskStore.self) private var store
    let upload: PendingAiTaskUpload

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            switch upload.phase {
            case .sending:
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text(L10n.aiTaskUploadSending)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
            case .waiting:
                OfflineWaitingText()
            case .refused:
                LedgerStatusText(
                    text: L10n.aiTaskUploadFailedTitle,
                    systemImage: "exclamationmark.triangle",
                    tint: Ledger.warning
                )
            }
            Text(
                upload.description ?? (
                    upload.photoCount > 1
                        ? L10n.aiTasksPhotosOnly(upload.photoCount)
                        : L10n.aiTasksPhotoOnly
                )
            )
            .ledgerType(.body)
            .foregroundStyle(Ledger.ink)
            if upload.phase == .waiting {
                LedgerFormNote(L10n.offlineWaitingHint)
            }
            if upload.phase == .refused {
                LedgerFormNote(L10n.offlineMealRefused)
                HStack(spacing: 8) {
                    Button(L10n.retry) { store.retryUpload(id: upload.id) }
                    Button(L10n.discard, role: .destructive) { store.discardUpload(id: upload.id) }
                }
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
                .lineLimit(1)
                .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The one line every kind of thing that waits on the device carries.
struct OfflineWaitingText: View {
    var body: some View {
        LedgerStatusText(text: L10n.offlineWaiting, systemImage: "clock", tint: Ledger.secondary)
    }
}

private struct AiTaskRow: View {
    let task: AiTask
    /// Claude's progress on a pending task, for the status line.
    var claudeState: AiTaskClaudeState?
    /// A change to it has not reached the server yet.
    var isWaiting = false
    /// Opens the edit sheet — `nil` for completed/dismissed tasks, which stay
    /// read-only.
    var onEdit: (() -> Void)?
    var onProposalNotice: (String) -> Void = { _ in }

    @State private var galleryIndex = 0
    @State private var showGallery = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !task.photoUrls.isEmpty {
                AiTaskPhotoStrip(photoUrls: task.photoUrls) { index in
                    galleryIndex = index
                    showGallery = true
                }
            }
            AiTaskRowText(task: task, claudeState: isWaiting ? nil : claudeState, onEdit: onEdit)
            if isWaiting {
                OfflineWaitingText()
            }
            if let proposal = task.openProposal {
                ClaudeProposalCard(task: task, proposal: proposal, onNotice: onProposalNotice)
            }
            if let thread = task.claudeThread {
                AiTaskThreadView(task: task, thread: thread)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .fullScreenCover(isPresented: $showGallery) {
            AiTaskImageViewer(imageUrls: task.photoUrls, initialIndex: galleryIndex) {
                showGallery = false
            }
            .ledgerSheet()
        }
    }
}

/// When and which meal (mono), the description, Claude's state, the
/// assistant's own words and who resolved the task — tappable to edit an open
/// task. Kept apart from the photo strip, which holds its own per-photo
/// buttons that a wrapping tap gesture would otherwise shadow.
private struct AiTaskRowText: View {
    let task: AiTask
    let claudeState: AiTaskClaudeState?
    let onEdit: (() -> Void)?

    /// Claude is checked first: it stores `processedBy` as `"assistant"`, which
    /// would otherwise read as the MCP assistant.
    private var processedByLabel: String? {
        guard task.status != "pending" else { return nil }
        if task.isProcessedByClaude { return L10n.aiTasksProcessedByClaude }
        return task.processedBy.flatMap { L10n.aiTasksProcessedBy($0) }
    }

    /// "Today · 12:30 · Lunch", dropping whichever parts the task lacks.
    private var taskSubtitle: String {
        let day = DateFormatting.date(from: task.date).map { L10n.dayLabel($0) } ?? task.date
        let time = task.eatenAt
            .flatMap { DateFormatting.isoDateTime(from: $0) }
            .map { DateFormatting.timeString(from: $0) }
        return [day, time, task.mealType.map { L10n.mealName($0) }]
            .compactMap { $0 }
            .joined(separator: " \u{00B7} ")
    }

    var body: some View {
        if let onEdit {
            content
                .contentShape(Rectangle())
                .onTapGesture { onEdit() }
                // A bare onTapGesture is invisible to VoiceOver — expose it as
                // a real action instead of relying on the gesture.
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction { onEdit() }
        } else {
            content
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(taskSubtitle)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(2)
                if task.isUnreadDismissal || task.hasUnreadReplies {
                    UnreadChip()
                }
            }

            if let description = task.description, !description.isEmpty {
                Text(description)
                    .ledgerType(.body)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
            } else if !task.photoUrls.isEmpty {
                Text(
                    task.photoUrls.count > 1
                        ? L10n.aiTasksPhotosOnly(task.photoUrls.count)
                        : L10n.aiTasksPhotoOnly
                )
                .ledgerType(.body)
                .italic()
                .foregroundStyle(Ledger.secondary)
            }

            if let claudeState, !(claudeState == .proposed && task.openProposal != nil) {
                LedgerStatusText(
                    text: L10n.aiTasksClaudeState(claudeState),
                    systemImage: claudeState == .blocked ? "exclamationmark.triangle" : "sparkles",
                    tint: claudeState == .blocked ? Ledger.warning : Ledger.secondary
                )
            }

            // The assistant's own words. On a dismissal this is the whole point of the
            // screen — it says why the meal was not logged — so it reads as body
            // text under its own label rather than as a muted caption.
            if let summary = task.resultSummary, !summary.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(L10n.aiTasksAgentComment)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                    Text(summary)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, 2)
            }

            // Who resolved this — only ever set once the task leaves pending,
            // mirroring the web `AiTaskCard`'s own label.
            if let label = processedByLabel {
                Text(label)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Every photo of the meal, in a row — not just the first with a "+N" badge —
/// so the user can check any of them against what the assistant read without
/// leaving the list. Tapping one opens it full screen.
private struct AiTaskPhotoStrip: View {
    let photoUrls: [String]
    let onOpen: (Int) -> Void

    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 64

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(photoUrls.enumerated()), id: \.offset) { index, url in
                    Button {
                        onOpen(index)
                    } label: {
                        FoodImageView(imageUrl: url)
                            .frame(width: side, height: side)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.aiTasksPhotoIndex(index + 1, photoUrls.count))
                }
            }
        }
    }
}

/// A meal `AiTaskProcessor` (this iPhone, in review-first mode) has already
/// read but not logged yet — tapping opens `AIMealReviewView` to confirm or
/// edit it, mirroring `AiTaskRow`'s layout.
private struct ReadyForReviewRow: View {
    let draft: ProcessedAiTaskDraft

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            LedgerStatusText(
                text: L10n.aiTaskProcessorReadyForReview,
                systemImage: "sparkles",
                tint: Ledger.accent
            )
            Text(draft.items.map(\.name).joined(separator: ", "))
                .ledgerType(.body)
                .foregroundStyle(Ledger.ink)
                .multilineTextAlignment(.leading)
            Text(L10n.aiTaskProcessorReviewHint)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .multilineTextAlignment(.leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

/// Claude's suggested entries for a pending task, as a ledger group: every
/// item starts selected, "Log selected" sends the selection to the accept
/// endpoint, "Discard" dismisses the task. A failed accept keeps the selection
/// so it can be retried.
private struct ClaudeProposalCard: View {
    @Environment(AiTaskStore.self) private var store

    let task: AiTask
    let proposal: AiTaskProposal
    let onNotice: (String) -> Void

    @State private var storedSelection: Set<String>
    @State private var seen: Set<String>
    @State private var isWorking = false
    @State private var inlineMessage: String?

    init(task: AiTask, proposal: AiTaskProposal, onNotice: @escaping (String) -> Void) {
        self.task = task
        self.proposal = proposal
        self.onNotice = onNotice
        _storedSelection = State(initialValue: Set(proposal.items.map(\.id)))
        _seen = State(initialValue: Set(proposal.items.map(\.id)))
    }

    /// Reconciled against the proposal on every render, so a regenerated
    /// proposal never shows a frame with the old selection.
    private var current: (selected: Set<String>, seen: Set<String>) {
        AiTaskProposalSelection.reconciled(
            selected: storedSelection, seen: seen, ids: proposal.items.map(\.id)
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.aiTasksProposalTitle) {
                LedgerSectionTotal("\(current.selected.count)/\(proposal.items.count)")
            }
            if let summary = proposal.summary, !summary.isEmpty {
                Text(summary)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, 10)
                    .ledgerDivider()
            }
            ForEach(proposal.items) { item in
                ClaudeProposalItemRow(item: item, isSelected: current.selected.contains(item.id)) {
                    let reconciled = current
                    storedSelection = AiTaskProposalSelection.toggled(item.id, in: reconciled.selected)
                    seen = reconciled.seen
                    inlineMessage = nil
                }
            }
            if let inlineMessage {
                LedgerFormNote(inlineMessage, tint: Ledger.destructive)
                    .padding(.top, 10)
            }
            HStack(spacing: 10) {
                Button(role: .destructive) {
                    Task { await discard() }
                } label: {
                    Text(L10n.aiTasksProposalDiscard)
                }
                .buttonStyle(.ledgerSecondaryWide)
                Button {
                    Task { await accept() }
                } label: {
                    Text(L10n.aiTasksProposalLog)
                }
                .buttonStyle(.ledgerPrimaryWide)
            }
            .disabled(isWorking)
            .padding(.top, 14)
        }
        .padding(.top, 4)
        .onChange(of: proposal.items.map(\.id)) {
            storedSelection = current.selected
            seen = current.seen
        }
    }

    private func accept() async {
        let ids = AiTaskProposalSelection.itemIds(items: proposal.items, selected: current.selected)
        guard !ids.isEmpty else {
            inlineMessage = L10n.aiTasksProposalNoneSelected
            return
        }
        inlineMessage = nil
        isWorking = true
        defer { isWorking = false }
        switch await store.acceptProposal(id: task.id, itemIds: ids) {
        case .done: onNotice(L10n.aiTasksProposalLogged)
        case .waiting: onNotice(L10n.offlineChangeKept)
        case .conflict: onNotice(L10n.aiTasksProposalAcceptConflict)
        case .failed: inlineMessage = L10n.aiTasksProposalAcceptFailed
        }
    }

    private func discard() async {
        inlineMessage = nil
        isWorking = true
        defer { isWorking = false }
        switch await store.dismiss(id: task.id) {
        case .done, .waiting: break
        case .conflict: onNotice(L10n.offlineTaskChanged)
        case .failed: inlineMessage = L10n.somethingWentWrong
        }
    }
}

/// One suggested entry: a check, the name (with "new food" and the amount
/// under it), its macros in mono and the calories on the right.
private struct ClaudeProposalItemRow: View {
    let item: AiTaskProposalItem
    let isSelected: Bool
    let onToggle: () -> Void


    private var macroLine: String {
        let fmt: (Double) -> String = { AiTaskProposalSelection.format($0) }
        return "P \(fmt(item.protein)) \u{00B7} C \(fmt(item.carbs)) \u{00B7} F \(fmt(item.fat)) \u{00B7} Fi \(fmt(item.fiber))"
    }

    var body: some View {
        Button(action: onToggle) {
            HStack(alignment: .center, spacing: 12) {
                LedgerCheckbox(isOn: isSelected)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .multilineTextAlignment(.leading)
                    if item.newFood != nil {
                        LedgerStatusText(text: L10n.aiTasksProposalNewFood, tint: Ledger.accent)
                    }
                    if let quantity = item.quantityDescription, !quantity.isEmpty {
                        Text(quantity)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .multilineTextAlignment(.leading)
                    }
                    Text(macroLine)
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(verbatim: "\(AiTaskProposalSelection.format(item.calories)) kcal")
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .fixedSize()
            }
            .padding(.vertical, 10)
            .ledgerDivider()
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// Whether anything is presented over the list it sits in: an alert, the photo
/// viewer, this view's own sheets, or a sheet the app presented from elsewhere
/// (a notification's deep link over the Settings tab). UIKit does not announce
/// a presentation to the views underneath, so this is asked when it matters.
@MainActor
final class PresentationCoverProbe {
    weak var view: UIView?

    nonisolated init() {}

    /// Not attached or not in a window counts as covered, so an answer is
    /// never marked read on a guess.
    var isCovered: Bool {
        guard let attached = view, attached.window != nil else { return true }
        var responder: UIResponder? = attached
        var controller: UIViewController?
        while let current = responder {
            if let found = current as? UIViewController {
                controller = found
                break
            }
            responder = current.next
        }
        while let current = controller {
            if current.presentedViewController != nil {
                return true
            }
            controller = current.parent
        }
        return false
    }
}

/// Attaches a `PresentationCoverProbe` to the list's place in the view hierarchy.
private struct PresentationCoverProbeView: UIViewRepresentable {
    let probe: PresentationCoverProbe

    func makeUIView(context _: Context) -> UIView {
        let view = UIView(frame: .zero)
        view.isUserInteractionEnabled = false
        probe.view = view
        return view
    }

    func updateUIView(_ uiView: UIView, context _: Context) {
        probe.view = uiView
    }
}
