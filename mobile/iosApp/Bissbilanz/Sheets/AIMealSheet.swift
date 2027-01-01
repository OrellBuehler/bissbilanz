import PhotosUI
import SwiftUI

/// Mirrors the description limit in the server's AI task validation.
private let maxAiTaskDescriptionLength = 2000

/// Entry point for AI-assisted meal logging: a free-text description (and
/// optionally up to `AiTaskLimits.maxPhotos` photos) can either be estimated
/// via `MealEstimator`
/// — pushing `AIMealReviewView` within this sheet's stack — or queued as an
/// `AiTask` for the assistant to pick up later. Text estimation runs on-device
/// on Apple Intelligence devices (iOS 26+, see `MealEstimatorAvailability`),
/// falling back to Apple's Private Cloud Compute (iOS 27+, see
/// `MealEstimator.canEstimate`) when on-device is unavailable, refuses,
/// overflows, or comes back weak. Photo estimation needs iOS 27+ and takes the
/// same route (see `MealEstimator.supportsPhotoInput`); it is what makes the
/// photo picker useful in Local mode, which has no server to queue a task on. In Synced
/// mode, queueing is a secondary action where estimation is available and the
/// only action where it isn't — but only once an assistant is actually
/// connected (`McpConnectionStatus`), since an `AiTask` otherwise has nothing
/// to process it.
struct AIMealSheet: View {
    @Environment(MealEstimator.self) private var mealEstimator
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AiTaskStore.self) private var aiTaskStore
    @Environment(AppModeManager.self) private var appMode
    @Environment(McpConnectionStatus.self) private var mcpConnectionStatus
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.dismiss) private var dismiss

    let date: String
    var onLogged: (Int) -> Void = { _ in }
    /// The message to show: the meal is on its way, or waits on this device.
    var onQueued: (String) -> Void = { _ in }

    @State private var description = ""
    @State private var mealType: String
    // Off means "when I sent it": the server stamps its own clock on a task
    // for today and leaves a back-dated one to the assistant.
    @State private var setsTime = false
    @State private var eatenTime = Date()
    @State private var isEstimating = false
    @State private var errorMessage: String?
    @State private var estimate: MealEstimate?

    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var attachedImages: [UIImage] = []
    @State private var showCamera = false
    @State private var isSendingToAssistant = false
    @State private var pendingTaskCount: Int?
    @State private var showConnectAssistant = false
    @State private var detent: PresentationDetent = .medium
    @State private var voice = VoiceInputController()
    /// Floor for both action labels, so a one-line title still fills the same
    /// box as a title that wraps. Scales with Dynamic Type because the wrapped
    /// title does too. Only applied when the row actually holds both buttons.
    @ScaledMetric(relativeTo: .body) private var actionLabelMinHeight: CGFloat = 44

    private let mealTypes = ["Breakfast", "Lunch", "Dinner", "Snacks"]

    init(date: String, onLogged: @escaping (Int) -> Void = { _ in }, onQueued: @escaping (String) -> Void = { _ in }) {
        self.date = date
        self.onLogged = onLogged
        self.onQueued = onQueued
        _mealType = State(initialValue: Self.mealForCurrentTime())
    }

    /// The day the meal lands on, as the header's eyebrow.
    private var dayEyebrow: String? {
        DateFormatting.date(from: date).map { LedgerDateFormat.weekdayDayMonth($0) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LedgerScreenHeader(eyebrow: dayEyebrow, title: L10n.aiMealEstimate) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                    AIMealWhenSection(
                        mealType: $mealType,
                        mealTypes: mealTypes,
                        setsTime: $setsTime,
                        eatenTime: $eatenTime,
                        showsTime: !appMode.isLocal,
                        dayLabel: dayLabel
                    )
                    AIMealDescriptionSection(description: $description, voice: voice)
                        .onChange(of: description) { _, newValue in
                            voice.dismissFailure()
                            if newValue.count > maxAiTaskDescriptionLength {
                                description = String(newValue.prefix(maxAiTaskDescriptionLength))
                            }
                        }
                    // Shown in Synced mode regardless (for "send to assistant"), and in
                    // Local mode only when photo estimation can use them —
                    // Local mode has no server to queue a task on.
                    if !appMode.isLocal || mealEstimator.supportsPhotoInput {
                        AIMealPhotoSection(
                            attachedImages: $attachedImages,
                            selectedPhotoItems: $selectedPhotoItems,
                            estimateLimit: mealEstimator.supportsPhotoInput ? MealEstimator.maxEstimatePhotos : nil,
                            onCamera: { showCamera = true }
                        )
                    }
                    if hasHints {
                        AIMealHints(
                            availabilityMessage: availabilityMessage,
                            claudeHint: !appMode.isLocal && isClaudeProcessor ? claudeCaptureHint : nil,
                            showsAssistantConnectionHint: showsAssistantConnectionHint,
                            onConnect: {
                                detent = .large
                                showConnectAssistant = true
                            }
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                actionBar
            }
            .navigationTitle(L10n.aiMealEstimate)
            .toolbar(.hidden, for: .navigationBar)
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
            // The review pushes within this sheet's stack instead of stacking
            // a second sheet; Back returns to the form, and a successful log
            // captures this sheet's dismiss to close the whole flow.
            // (isPresented: rather than item-based because MealEstimate isn't
            // Hashable.)
            .navigationDestination(isPresented: .init(
                get: { estimate != nil },
                set: { if !$0 { estimate = nil } }
            )) {
                if let estimate {
                    AIMealReviewView(estimate: estimate, date: date, mealType: mealType) { count in
                        onLogged(count)
                        dismiss()
                    }
                }
            }
            .navigationDestination(isPresented: $showConnectAssistant) {
                ConnectAssistantView()
            }
            .fullScreenCover(isPresented: $showCamera) {
                CameraPicker(
                    onImage: { image in
                        showCamera = false
                        attachCaptured(image)
                    },
                    onCancel: { showCamera = false }
                )
                .ignoresSafeArea()
                .ledgerSheet()
            }
            .onChange(of: selectedPhotoItems) { _, items in
                guard !items.isEmpty else { return }
                loadPhotos(items)
            }
            .onAppear { mealEstimator.prewarm() }
            .onDisappear { voice.cancel() }
            // The voice block sits under the field, below the fold at medium height.
            .onChange(of: voice.phase.isActive) { _, active in
                if active {
                    detent = .large
                }
            }
            .task { await loadPendingCount() }
            .task { await voice.refreshAvailability() }
            // Best-effort refresh, never awaited by anything the user is
            // looking at — the disabled state and hint above already render
            // from the cached value.
            .task { await mcpConnectionStatus.refresh() }
        }
        .presentationDetents([.medium, .large], selection: $detent)
    }

    /// Whether any of the notes above the actions has something to say.
    private var hasHints: Bool {
        !availabilityMessage.isEmpty || (!appMode.isLocal && isClaudeProcessor) || showsAssistantConnectionHint
    }

    /// Whether the bottom bar has anything to show. In Local mode while the
    /// on-device model is unavailable it has neither action, and an empty
    /// bar would only draw its hairline.
    private var hasActions: Bool {
        mealEstimator.canEstimate || !appMode.isLocal || (pendingTaskCount ?? 0) > 0
    }

    /// Both actions share the bottom bar, side by side, so they read as a
    /// single control group; the pending count sits above them.
    @ViewBuilder
    private var actionBar: some View {
        if hasActions {
            actionBarContent
        }
    }

    private var actionBarContent: some View {
        LedgerBottomBar {
            VStack(spacing: 10) {
                if let pendingTaskCount, pendingTaskCount > 0 {
                    LedgerFormNote(L10n.aiTaskPendingCount(pendingTaskCount))
                }
                HStack(spacing: 10) {
                    if mealEstimator.canEstimate {
                        estimateButton
                    }
                    if !appMode.isLocal {
                        sendToAssistantButton
                    }
                }
                // Both buttons fill the row's height, so the taller
                // (wrapped) title sets it and the other grows to match.
                .fixedSize(horizontal: false, vertical: true)
                .controlSize(.large)
            }
        }
    }

    private var estimateButton: some View {
        Button {
            Task { await runEstimate() }
        } label: {
            actionLabel(
                title: isEstimating ? L10n.aiMealEstimating : L10n.aiMealEstimateButton,
                showsProgress: isEstimating
            )
        }
        .disabled(!canEstimate)
        .buttonStyle(.ledgerPrimaryWide)
    }

    /// True only when the estimate and queue actions share the row. Alone, a
    /// button spans the full width and its title fits on one line, so it keeps
    /// the standard control height instead of the two-line floor.
    private var showsBothActions: Bool {
        mealEstimator.canEstimate && !appMode.isLocal
    }

    /// The shared shape of both action labels: half the row each and the full
    /// row height, so the pair always reads as one control group even when the
    /// longer title ("Send to My Assistant", longer still in German) wraps.
    private func actionLabel(title: String, showsProgress: Bool) -> some View {
        HStack(spacing: 6) {
            if showsProgress {
                ProgressView()
            }
            Text(title)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.center)
        }
        .frame(
            maxWidth: .infinity,
            minHeight: showsBothActions ? actionLabelMinHeight : nil,
            maxHeight: .infinity
        )
    }

    /// This iPhone processes queued tasks itself instead of the MCP
    /// assistant — the queue button stays useful (and relabels itself) even
    /// with no assistant connected at all.
    private var isDeviceProcessor: Bool {
        preferencesRepository.preferences()?.effectiveAiTaskProcessor == Preferences.aiTaskProcessorDevice
    }

    /// Claude processes queued tasks on the server: chosen and available. A
    /// chosen-but-unavailable Claude behaves like the assistant processor.
    private var isClaudeProcessor: Bool {
        ClaudeProcessorOption.isActive(
            effective: preferencesRepository.preferences()?.effectiveAiTaskProcessor ?? "",
            capability: preferencesRepository.claudeCapability
        )
    }

    private var claudeCaptureHint: String {
        let autoLog = preferencesRepository.preferences()?.aiTaskAutoLog ?? false
        return autoLog ? L10n.aiTasksCaptureHintClaude : L10n.aiTasksCaptureHintClaudeReview
    }

    private var queueButtonTitle: String {
        if isClaudeProcessor { return L10n.aiTaskSendToClaudeButton }
        return isDeviceProcessor ? L10n.aiTaskProcessLaterButton : L10n.aiTaskSendButton
    }

    /// `.buttonStyle(.ledgerSecondaryWide)` and `.buttonStyle(.ledgerPrimaryWide)` are
    /// distinct concrete types, so the style can't be chosen with a ternary —
    /// branching the whole button through `@ViewBuilder` is the pattern that
    /// type-checks.
    @ViewBuilder
    private var sendToAssistantButton: some View {
        let button = Button {
            sendToAssistant()
        } label: {
            actionLabel(
                title: isSendingToAssistant
                    ? L10n.aiTaskSending
                    : queueButtonTitle,
                showsProgress: isSendingToAssistant
            )
        }
        .disabled(
            !canSendToAssistant || isSendingToAssistant || isEstimating || voice.phase.isActive
                || !(isDeviceProcessor || isClaudeProcessor || mcpConnectionStatus.isConnected)
        )

        if mealEstimator.canEstimate {
            button.buttonStyle(.ledgerSecondaryWide)
        } else {
            button.buttonStyle(.ledgerPrimaryWide)
        }
    }

    private var trimmedDescription: String {
        description.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var canSendToAssistant: Bool {
        !trimmedDescription.isEmpty || !attachedImages.isEmpty
    }

    /// Text is always usable; attached photos only count when this device can
    /// actually estimate from them, on-device or via Private Cloud Compute
    /// (`AIMealReviewView` never sees photos otherwise — there is no
    /// Bissbilanz-server estimation path).
    private var canEstimate: Bool {
        let hasUsablePhotos = mealEstimator.supportsPhotoInput && !attachedImages.isEmpty
        return (!trimmedDescription.isEmpty || hasUsablePhotos) && !isEstimating && !isSendingToAssistant
            && !voice.phase.isActive
    }

    /// Shown next to a disabled "Send to Assistant": the button exists (the
    /// user is signed in) but nothing would ever pick the task up. Not shown
    /// when this iPhone is the processor — the task always has someone to
    /// pick it up in that case.
    private var showsAssistantConnectionHint: Bool {
        !appMode.isLocal && !isDeviceProcessor && !isClaudeProcessor && !mcpConnectionStatus.isConnected
    }

    /// Empty once an estimate can actually be produced (on-device or, absent
    /// that, Private Cloud Compute) — otherwise the on-device unavailability
    /// reason, or a Private Cloud Compute notice when that's why the estimate
    /// button is showing at all despite on-device being unavailable.
    private var availabilityMessage: String {
        switch mealEstimator.availability {
        case .available:
            ""
        case .deviceNotEligible, .appleIntelligenceDisabled, .modelNotReady, .osUnsupported:
            mealEstimator.isPrivateCloudComputeAvailable ? L10n.aiMealPrivateCloudNotice : onDeviceUnavailableMessage
        }
    }

    private var onDeviceUnavailableMessage: String {
        switch mealEstimator.availability {
        case .available: ""
        case .deviceNotEligible: L10n.aiMealDeviceNotEligible
        case .appleIntelligenceDisabled: L10n.aiMealAppleIntelligenceDisabled
        case .modelNotReady: L10n.aiMealModelNotReady
        case .osUnsupported: L10n.aiMealOsUnsupported
        }
    }

    private func runEstimate() async {
        isEstimating = true
        errorMessage = nil
        do {
            estimate = try await mealEstimator.estimate(description: trimmedDescription, images: attachedImages)
            // The pushed review is cramped at medium height — promote the
            // sheet once there is something to review.
            detent = .large
        } catch let error as MealEstimatorError {
            // Refusals are the user's to fix, a context overflow was reported by
            // `MealEstimator.estimateWithFallback` once nothing produced an
            // estimate, and a decoding failure once its retries ran out.
            if case .generationFailed = error {
                ErrorReporter.captureWarning("Meal estimate failed", context: ["reason": error.telemetryReason])
            }
            errorMessage = error.localizedMessage
        } catch {
            errorMessage = error.localizedDescription
        }
        isEstimating = false
    }

    private func attachCaptured(_ image: UIImage) {
        guard attachedImages.count < AiTaskLimits.maxPhotos else { return }
        Task {
            let shrunk = await image.downscaledForAttachment()
            if attachedImages.count < AiTaskLimits.maxPhotos { attachedImages.append(shrunk) }
        }
    }

    private func loadPhotos(_ items: [PhotosPickerItem]) {
        Task {
            var loaded: [UIImage] = []
            for item in items {
                guard let data = try? await item.loadTransferable(type: Data.self),
                      let image = UIImage(data: data)
                else { continue }
                let shrunk = await image.downscaledForAttachment()
                loaded.append(shrunk)
            }
            let room = AiTaskLimits.maxPhotos - attachedImages.count
            attachedImages.append(contentsOf: loaded.prefix(room))
            // The picker keeps its selection, so clearing it is what lets the
            // same photo be picked again after a removal.
            selectedPhotoItems = []
        }
    }

    private func loadPendingCount() async {
        guard !appMode.isLocal else { return }
        pendingTaskCount = try? await api.listAiTasks(status: "pending", limit: 1).total
    }

    /// Hands the meal to `AiTaskStore`, which encodes and uploads it in the
    /// background — the sheet closes at once instead of holding the user (and the
    /// request) hostage to the uplink.
    private func sendToAssistant() {
        let isOnItsWay = aiTaskStore.enqueue(AiTaskUploadDraft(
            description: trimmedDescription.isEmpty ? nil : trimmedDescription,
            images: attachedImages,
            date: date,
            mealType: mealType,
            eatenAt: setsTime ? eatenAtString() : nil
        ))
        onQueued(isOnItsWay ? L10n.aiTaskQueued : L10n.offlineMealKept)
        dismiss()
    }

    /// The picked time-of-day on the task's day as the UTC ISO-8601 wire value,
    /// mirroring `EntryEditSheet.eatenAtString()`.
    private func eatenAtString() -> String? {
        guard let day = DateFormatting.date(from: date) else { return nil }
        return DateFormatting.eatenAtString(time: eatenTime, on: day)
    }

    /// The task's day as shown on the day card, e.g. "Sep 9, 2026".
    private var dayLabel: String {
        DateFormatting.date(from: date).map { L10n.dayLabel($0) } ?? date
    }

    private static func mealForCurrentTime() -> String {
        MealTiming.mealForCurrentTime()
    }
}

/// What was eaten, typed or spoken: "Speak" in the header where voice input
/// is offered, and its block under the field while it runs. The heard text is
/// appended to what is already there.
private struct AIMealDescriptionSection: View {
    @Binding var description: String
    let voice: VoiceInputController

    var body: some View {
        LedgerFormSection(L10n.aiMealWhatDidYouEat) {
            VoiceInputAction(voice: voice) { heard in
                description = VoiceTranscript.join(description, heard)
            }
        } content: {
            VStack(alignment: .leading, spacing: 12) {
                LedgerTextArea(
                    title: L10n.aiMealWhatDidYouEat,
                    text: $description,
                    prompt: L10n.aiMealDescriptionPlaceholder,
                    lines: 4 ... 8
                )
                if voice.phase != .idle {
                    VoiceInputPanel(voice: voice)
                }
            }
            .padding(.top, 12)
        }
    }
}

/// The meal the estimate files under and, in Synced mode, the optional time
/// it was eaten.
private struct AIMealWhenSection: View {
    @Binding var mealType: String
    let mealTypes: [String]
    @Binding var setsTime: Bool
    @Binding var eatenTime: Date
    let showsTime: Bool
    let dayLabel: String

    private var footer: String? {
        guard showsTime else { return nil }
        return setsTime ? L10n.aiTaskTimeOnDayHint(dayLabel) : L10n.aiTaskTimeHint
    }

    var body: some View {
        LedgerFormSection(L10n.ledgerLogTo, footer: footer) {
            LedgerChoiceRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
            if showsTime {
                LedgerToggleRow(L10n.aiTaskSetTime, isOn: $setsTime)
                if setsTime {
                    // The picker only shows a clock, and the sheet can be open
                    // for yesterday's day card after midnight — name the day
                    // the time lands on.
                    LedgerTimeRow(L10n.time, selection: $eatenTime, supportingText: dayLabel)
                }
            }
        }
    }
}

/// The attached photos with their remove buttons, the camera and library
/// buttons while there is room, and the count and limit notes.
private struct AIMealPhotoSection: View {
    @Binding var attachedImages: [UIImage]
    @Binding var selectedPhotoItems: [PhotosPickerItem]
    let estimateLimit: Int?
    let onCamera: () -> Void

    var body: some View {
        LedgerFormSection(L10n.aiTaskPhotoSectionTitle) {
            VStack(alignment: .leading, spacing: 12) {
                if !attachedImages.isEmpty {
                    AIMealPhotoStrip(images: $attachedImages)
                }
                if attachedImages.count < AiTaskLimits.maxPhotos {
                    HStack(spacing: 10) {
                        if UIImagePickerController.isSourceTypeAvailable(.camera) {
                            Button(action: onCamera) {
                                Label(L10n.takePhoto, systemImage: "camera")
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                            }
                            .buttonStyle(.ledgerSecondary)
                        }
                        PhotosPicker(
                            selection: $selectedPhotoItems,
                            maxSelectionCount: AiTaskLimits.maxPhotos - attachedImages.count,
                            matching: .images
                        ) {
                            Label(L10n.choosePhoto, systemImage: "photo.on.rectangle")
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                        .buttonStyle(.ledgerSecondary)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                AiTaskPhotoNote(count: attachedImages.count, estimateLimit: estimateLimit)
            }
            .padding(.top, 12)
        }
    }
}

/// The attached photos side by side, each with a remove button on its corner.
private struct AIMealPhotoStrip: View {
    @Binding var images: [UIImage]

    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 80

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(images.enumerated()), id: \.offset) { index, image in
                    ZStack(alignment: .topTrailing) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(width: side, height: side)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                            .accessibilityHidden(true)
                        Button(role: .destructive) {
                            images.remove(at: index)
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.ledger(.title3))
                                .foregroundStyle(Ledger.onInk, Ledger.ink)
                                .padding(4)
                                .frame(
                                    width: Ledger.Metric.touchTarget,
                                    height: Ledger.Metric.touchTarget,
                                    alignment: .topTrailing
                                )
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(L10n.removePhoto)
                    }
                }
            }
        }
    }
}

/// Why estimating is unavailable or routed elsewhere, and the way to connect
/// an assistant when nothing would pick a queued meal up.
private struct AIMealHints: View {
    let availabilityMessage: String
    let claudeHint: String?
    let showsAssistantConnectionHint: Bool
    let onConnect: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !availabilityMessage.isEmpty {
                LedgerFormNote(availabilityMessage, systemImage: "sparkles")
            }
            if let claudeHint {
                LedgerFormNote(claudeHint, systemImage: "sparkles")
            }
            if showsAssistantConnectionHint {
                LedgerFormNote(L10n.aiTaskNoAssistantConnected, systemImage: "person.crop.circle.badge.questionmark")
                Button(action: onConnect) {
                    Label(L10n.connectAssistantTitle, systemImage: "link")
                }
                .buttonStyle(.ledgerSecondaryWide)
            }
        }
    }
}
