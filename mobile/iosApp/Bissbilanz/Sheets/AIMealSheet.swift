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
    var onQueued: () -> Void = {}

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
    /// Floor for both action labels, so a one-line title still fills the same
    /// box as a title that wraps. Scales with Dynamic Type because the wrapped
    /// title does too. Only applied when the row actually holds both buttons.
    @ScaledMetric(relativeTo: .body) private var actionLabelMinHeight: CGFloat = 44

    private let mealTypes = ["Breakfast", "Lunch", "Dinner", "Snacks"]

    init(date: String, onLogged: @escaping (Int) -> Void = { _ in }, onQueued: @escaping () -> Void = {}) {
        self.date = date
        self.onLogged = onLogged
        self.onQueued = onQueued
        _mealType = State(initialValue: Self.mealForCurrentTime())
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker(L10n.meal, selection: $mealType) {
                        ForEach(mealTypes, id: \.self) { meal in
                            Text(L10n.mealName(meal)).tag(meal)
                        }
                    }
                    .pickerStyle(.menu)
                    if !appMode.isLocal {
                        Toggle(L10n.aiTaskSetTime, isOn: $setsTime)
                        if setsTime {
                            // The picker only shows a clock, and the sheet
                            // can be open for yesterday's day card after
                            // midnight — name the day the time lands on.
                            TimePickerRow(L10n.time, selection: $eatenTime, caption: dayLabel)
                        }
                    }
                } footer: {
                    if !appMode.isLocal {
                        Text(setsTime ? L10n.aiTaskTimeOnDayHint(dayLabel) : L10n.aiTaskTimeHint)
                    }
                }

                Section(L10n.aiMealWhatDidYouEat) {
                    TextField(L10n.aiMealDescriptionPlaceholder, text: $description, axis: .vertical)
                        .lineLimit(4 ... 8)
                        .onChange(of: description) { _, newValue in
                            if newValue.count > maxAiTaskDescriptionLength {
                                description = String(newValue.prefix(maxAiTaskDescriptionLength))
                            }
                        }
                }

                // Shown in Synced mode regardless (for "send to assistant"), and in
                // Local mode only when photo estimation can use them —
                // Local mode has no server to queue a task on.
                if !appMode.isLocal || mealEstimator.supportsPhotoInput {
                    Section(L10n.aiTaskPhotoSectionTitle) {
                        photoAttachmentRow
                    }
                }

                // Both actions share one row, side by side, so they read as
                // a single control group instead of two stacked bars.
                Section {
                    VStack(spacing: 8) {
                        if !availabilityMessage.isEmpty {
                            Label {
                                Text(availabilityMessage)
                            } icon: {
                                Image(systemName: "sparkles")
                            }
                            .font(.ledger(.footnote))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }

                        if !appMode.isLocal, isClaudeProcessor {
                            Label {
                                Text(claudeCaptureHint)
                            } icon: {
                                Image(systemName: "sparkles")
                            }
                            .font(.ledger(.footnote))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }

                        if showsAssistantConnectionHint {
                            Label {
                                Text(L10n.aiTaskNoAssistantConnected)
                            } icon: {
                                Image(systemName: "person.crop.circle.badge.questionmark")
                            }
                            .font(.ledger(.footnote))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)

                            Button {
                                detent = .large
                                showConnectAssistant = true
                            } label: {
                                Label(L10n.connectAssistantTitle, systemImage: "link")
                                    .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.ledgerSecondary)
                        }

                        HStack(spacing: 8) {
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
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                } footer: {
                    if let pendingTaskCount, pendingTaskCount > 0 {
                        Text(L10n.aiTaskPendingCount(pendingTaskCount))
                    }
                }
            }
            .brandForm()
            .keyboardDismissable()
            .navigationTitle(L10n.aiMealEstimate)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.cancel) { dismiss() }
                }
            }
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
            }
            .onChange(of: selectedPhotoItems) { _, items in
                guard !items.isEmpty else { return }
                loadPhotos(items)
            }
            .onAppear { mealEstimator.prewarm() }
            .task { await loadPendingCount() }
            // Best-effort refresh, never awaited by anything the user is
            // looking at — the disabled state and hint above already render
            // from the cached value.
            .task { await mcpConnectionStatus.refresh() }
        }
        .presentationDetents([.medium, .large], selection: $detent)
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
        .buttonStyle(.ledgerPrimary)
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

    /// `.buttonStyle(.ledgerSecondary)` and `.buttonStyle(.ledgerPrimary)` are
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
            !canSendToAssistant || isSendingToAssistant || isEstimating
                || !(isDeviceProcessor || isClaudeProcessor || mcpConnectionStatus.isConnected)
        )

        if mealEstimator.canEstimate {
            button.buttonStyle(.ledgerSecondary)
        } else {
            button.buttonStyle(.ledgerPrimary)
        }
    }

    @ViewBuilder
    private var photoAttachmentRow: some View {
        if !attachedImages.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(attachedImages.enumerated()), id: \.offset) { index, image in
                        ZStack(alignment: .topTrailing) {
                            Image(uiImage: image)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 80, height: 80)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                                .clipped()
                                .accessibilityHidden(true)
                            Button(role: .destructive) {
                                attachedImages.remove(at: index)
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .foregroundStyle(.white, .black.opacity(0.5))
                            }
                            .buttonStyle(.plain)
                            .padding(4)
                            .accessibilityLabel(L10n.removePhoto)
                        }
                    }
                }
            }
        }

        if attachedImages.count < AiTaskLimits.maxPhotos {
            HStack(spacing: 12) {
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button {
                        showCamera = true
                    } label: {
                        Label(L10n.takePhoto, systemImage: "camera")
                    }
                    .buttonStyle(.ledgerSecondary)
                }

                PhotosPicker(
                    selection: $selectedPhotoItems,
                    maxSelectionCount: AiTaskLimits.maxPhotos - attachedImages.count,
                    matching: .images
                ) {
                    Label(L10n.choosePhoto, systemImage: "photo.on.rectangle")
                }
                .buttonStyle(.ledgerSecondary)
            }
        }

        AiTaskPhotoNote(
            count: attachedImages.count,
            estimateLimit: mealEstimator.supportsPhotoInput ? MealEstimator.maxEstimatePhotos : nil
        )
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
        aiTaskStore.enqueue(AiTaskUploadDraft(
            description: trimmedDescription.isEmpty ? nil : trimmedDescription,
            images: attachedImages,
            date: date,
            mealType: mealType,
            eatenAt: setsTime ? eatenAtString() : nil
        ))
        onQueued()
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
