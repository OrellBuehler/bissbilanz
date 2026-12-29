import PhotosUI
import SwiftUI

/// Text (and photos) to put in the composer: a suggestion to finish, or a
/// message that did not go out, handed back.
struct ChatComposerSeed: Equatable {
    let id = UUID()
    var text: String
    var images: [UIImage] = []
}

/// The message box: multi-line text, photos (camera or library, within the
/// per-message and per-conversation caps), and Send — or Stop while the
/// assistant is answering (both, once the server queues messages and there is
/// text), or the microphone while the box is empty and voice input is offered
/// (the heard text lands in the box, sent with Send). The text and photos are
/// kept per conversation in the store, so leaving the screen keeps the draft.
struct ChatComposer: View {
    let conversationId: String
    let isEnabled: Bool
    /// A message of this chat is still on its way: one at a time.
    let isSending: Bool
    /// The run is queued or running: Stop instead of Send, or beside it when
    /// the server queues messages.
    let isAnswering: Bool
    /// The run waits for a confirmation: Stop is offered while the box is empty.
    let isWaiting: Bool
    let isStopping: Bool
    @Binding var seed: ChatComposerSeed?
    let onSend: (String, [UIImage]) -> Void
    let onStop: () -> Void

    @Environment(ChatStore.self) private var store
    @State private var text = ""
    @State private var images: [UIImage] = []
    @State private var pickerItems: [PhotosPickerItem] = []
    /// Set when shared photos did not all fit, until the composer changes.
    @State private var photosNotice: String?
    @State private var showPhotoPicker = false
    @State private var showCamera = false
    /// The same chat can be open on another tab: only the composer on screen
    /// takes shared photos.
    @State private var isOnScreen = false
    @State private var voice = VoiceInputController()
    @FocusState private var isFocused: Bool

    private var trimmed: String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var length: Int {
        ChatLimits.length(trimmed)
    }

    private var isTooLong: Bool {
        length > ChatLimits.maxTextLength
    }

    private var photoRoom: Int {
        max(0, store.photoRoom(in: conversationId) - images.count)
    }

    private var isQueueFull: Bool {
        store.isQueueFull(in: conversationId)
    }

    private var canSend: Bool {
        isEnabled && !isSending && (!isAnswering || store.canQueue) && !isQueueFull && !trimmed.isEmpty && !isTooLong
    }

    private var showsStop: Bool {
        isAnswering || (isWaiting && trimmed.isEmpty)
    }

    private var showsSend: Bool {
        ChatQueue.offersSend(showsStop: showsStop, canQueue: store.canQueue, text: trimmed)
    }

    private var showsMicrophone: Bool {
        voice.isOffered && isEnabled && trimmed.isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !images.isEmpty {
                attachmentStrip
            }
            if voice.phase != .idle {
                VoiceInputPanel(voice: voice, bleeds: false)
            }
            HStack(alignment: .bottom, spacing: 8) {
                attachButton
                field
                trailingButtons
            }
            if isQueueFull {
                Text(L10n.chatNotice(.queueFull))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 56)
            }
            if let photosNotice {
                Text(photosNotice)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 56)
            }
            if isTooLong {
                Text(L10n.chatTextTooLong(ChatLimits.maxTextLength))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
                    .padding(.leading, 56)
            }
        }
        .padding(.leading, 12)
        .padding(.trailing, Ledger.Metric.screenPadding)
        .padding(.top, 10)
        .padding(.bottom, 14)
        .onAppear {
            isOnScreen = true
            text = store.draft(for: conversationId)
            images = store.attachments(for: conversationId)
            takeSharedPhotos()
        }
        .onChange(of: store.readyPhotos(for: conversationId)?.id) { _, ready in
            guard ready != nil, isOnScreen else { return }
            takeSharedPhotos()
        }
        .onChange(of: text) { _, newValue in
            // Not for the draft put back when the composer appears.
            if newValue != store.draft(for: conversationId) {
                photosNotice = nil
            }
            store.setDraft(newValue, for: conversationId)
            voice.dismissFailure()
        }
        .onChange(of: images) { _, newValue in
            store.setAttachments(newValue, for: conversationId)
        }
        .onChange(of: seed) { _, newValue in
            guard let newValue else { return }
            text = newValue.text
            if !newValue.images.isEmpty {
                images += newValue.images.prefix(photoRoom)
            }
            seed = nil
            isFocused = true
        }
        .onChange(of: pickerItems) { _, items in
            guard !items.isEmpty else { return }
            loadPhotos(items)
        }
        .task { await voice.refreshAvailability() }
        .onDisappear {
            isOnScreen = false
            voice.cancel()
        }
        .photosPicker(
            isPresented: $showPhotoPicker,
            selection: $pickerItems,
            maxSelectionCount: max(1, photoRoom),
            matching: .images
        )
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker(
                onImage: { image in
                    showCamera = false
                    if photoRoom > 0 { images.append(image) }
                },
                onCancel: { showCamera = false }
            )
            .ignoresSafeArea()
            .ledgerSheet()
        }
    }

    private var field: some View {
        VStack(alignment: .trailing, spacing: 2) {
            TextField(L10n.chatComposerPlaceholder, text: $text, axis: .vertical)
                .ledgerType(.body)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1 ... 6)
                .focused($isFocused)
                .disabled(!isEnabled)
            if length > ChatLimits.maxTextLength - 500 {
                Text(verbatim: "\(length)/\(ChatLimits.maxTextLength)")
                    .ledgerType(.meta)
                    .foregroundStyle(isTooLong ? Ledger.destructive : Ledger.secondary)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .frame(minHeight: Ledger.Metric.touchTarget)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
    }

    private var attachButton: some View {
        Menu {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button {
                    showCamera = true
                } label: {
                    Label(L10n.takePhoto, systemImage: "camera")
                }
            }
            Button {
                showPhotoPicker = true
            } label: {
                Label(L10n.choosePhoto, systemImage: "photo.on.rectangle")
            }
        } label: {
            LedgerIconGlyph(systemImage: "photo.badge.plus")
        }
        .buttonStyle(.ledgerPress)
        .disabled(!isEnabled || photoRoom == 0)
        .accessibilityLabel(L10n.chatAttachPhoto)
        .accessibilityHint(photoRoom == 0 ? L10n.chatConversationPhotosFull : L10n.chatPhotoLimit(ChatLimits.maxPhotosPerMessage))
    }

    @ViewBuilder
    private var trailingButtons: some View {
        if showsStop {
            stopButton
        }
        if showsSend {
            sendButton
        }
    }

    /// Quiet beside Send: the ink square is for the one main action.
    private var stopButton: some View {
        Button(action: onStop) {
            if showsSend {
                LedgerIconGlyph(systemImage: isStopping ? "hourglass" : "stop.fill")
            } else {
                ChatComposerActionGlyph(systemImage: isStopping ? "hourglass" : "stop.fill")
            }
        }
        .buttonStyle(.ledgerPress)
        .disabled(isStopping)
        .accessibilityLabel(isStopping ? L10n.chatStopping : L10n.chatStop)
    }

    @ViewBuilder
    private var sendButton: some View {
        if showsMicrophone {
            VoiceInputMicButton(voice: voice) { heard in
                text = VoiceTranscript.join(text, heard)
            }
        } else {
            Button(action: send) {
                ChatComposerActionGlyph(systemImage: "arrow.up")
            }
            .buttonStyle(.ledgerPress)
            .disabled(!canSend)
            .accessibilityLabel(L10n.chatSend)
        }
    }

    private var attachmentStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(images.enumerated()), id: \.offset) { index, image in
                    ZStack(alignment: .topTrailing) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(width: 64, height: 64)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                            .accessibilityLabel(L10n.chatPhoto(index + 1))
                        Button {
                            guard images.indices.contains(index) else { return }
                            images.remove(at: index)
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(Ledger.onInk)
                                .frame(width: 20, height: 20)
                                .background(Ledger.ink, in: Circle())
                                .padding(4)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.ledgerPress)
                        .accessibilityLabel(L10n.removePhoto)
                    }
                }
            }
            .padding(.horizontal, 2)
        }
    }

    /// Photos shared from another app into this chat join what the composer
    /// already holds.
    private func takeSharedPhotos() {
        guard let taken = store.takeReadyPhotos(for: conversationId, attached: images.count) else { return }
        images += taken.images
        guard taken.leftOut else { return }
        let notice = store.photoRoom(in: conversationId) == 0 ? L10n.chatConversationPhotosFull : L10n.chatSharePhotosLeftOut
        photosNotice = notice
        UIAccessibility.post(notification: .announcement, argument: notice)
    }

    private func send() {
        guard canSend else { return }
        let message = trimmed
        let photos = images
        text = ""
        images = []
        photosNotice = nil
        onSend(message, photos)
    }

    private func loadPhotos(_ items: [PhotosPickerItem]) {
        Task {
            var loaded: [UIImage] = []
            for item in items {
                do {
                    guard let data = try await item.loadTransferable(type: Data.self),
                          let image = UIImage(data: data)
                    else { continue }
                    loaded.append(image)
                } catch {
                    ErrorReporter.addBreadcrumb("Chat photo could not be loaded", category: "chat", data: [
                        "reason": ErrorReporter.reason(for: error)
                    ])
                }
            }
            images.append(contentsOf: loaded.prefix(photoRoom))
            // The picker keeps its selection; clearing it lets the same photo
            // be picked again after a removal.
            pickerItems = []
        }
    }
}

/// The composer's Send and Stop: a solid ink square, radius 10, the glyph in
/// the on-ink colour; dimmed while it cannot be used.
private struct ChatComposerActionGlyph: View {
    let systemImage: String

    @Environment(\.isEnabled) private var isEnabled
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 17

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: glyph, weight: .semibold))
            .foregroundStyle(Ledger.onInk)
            .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget)
            .background(Ledger.ink, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
            .opacity(isEnabled ? 1 : 0.3)
            .contentShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
    }
}
