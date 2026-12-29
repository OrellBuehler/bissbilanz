import SwiftUI

/// Five stars to tap, 44 points each; tapping the set one again clears the
/// rating (`onChange` gets nil).
struct StarRating: View {
    let stars: Int?
    let label: String
    let onChange: (Int?) -> Void

    @ScaledMetric(relativeTo: .title2) private var glyph: CGFloat = 26

    var body: some View {
        HStack(spacing: 8) {
            ForEach(1 ... Rating.maxStars, id: \.self) { star in
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    onChange(stars == star ? nil : star)
                } label: {
                    Image(systemName: star <= (stars ?? 0) ? "star.fill" : "star")
                        .font(.system(size: min(glyph, 40)))
                        .foregroundStyle(Ledger.ink)
                        .frame(minWidth: Ledger.Metric.touchTarget, minHeight: Ledger.Metric.touchTarget)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.ledgerPress)
                .accessibilityLabel(L10n.ratingStars(star))
                .accessibilityAddTraits(stars == star ? .isSelected : [])
                .accessibilityIdentifier("rating.star.\(star)")
            }
        }
        // The first star lines up with the text above it, not its touch target.
        .padding(.leading, -9)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
    }
}

/// The user's stars in a list row: one star and the number.
struct RatingMark: View {
    let stars: Int

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "star.fill")
                .font(.ledger(.caption2))
            Text(verbatim: "\(stars)")
                .ledgerType(.meta)
        }
        .foregroundStyle(Ledger.ink)
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.ratingSpoken(stars))
    }
}

/// The five stars of a group in the Rated list, for the eye only: its title
/// names them.
struct RatingStars: View {
    let stars: Int

    var body: some View {
        HStack(spacing: 2) {
            ForEach(1 ... Rating.maxStars, id: \.self) { star in
                Image(systemName: star <= stars ? "star.fill" : "star")
                    .font(.ledger(.caption))
                    .foregroundStyle(star <= stars ? Ledger.ink : Ledger.tertiary)
            }
        }
        .accessibilityHidden(true)
    }
}

/// The user's own verdict on a food or recipe: stars, then a note once there is
/// something to note. The note is saved 1.2 s after the last key, when the field
/// loses the focus, and when the screen or the app is left. "Remove" clears both
/// and turns into "Undo" until the next star.
struct RatingSection: View {
    let rating: Int?
    let note: String?
    let onEdit: (RatingPatch) -> Void

    private static let noteDebounce: Duration = .milliseconds(1200)

    @State private var draft: String
    /// The note last sent or received, so leaving the field and then the screen
    /// saves an edit once.
    @State private var saved: String?
    @State private var commitTask: Task<Void, Never>?
    /// What "Remove" took away.
    @State private var removed: RatingPatch?
    @FocusState private var isNoteFocused: Bool
    @Environment(\.scenePhase) private var scenePhase

    init(rating: Int?, note: String?, onEdit: @escaping (RatingPatch) -> Void) {
        self.rating = rating
        self.note = note
        self.onEdit = onEdit
        _draft = State(initialValue: note ?? "")
        _saved = State(initialValue: Rating.note(note))
    }

    private var stars: Int? {
        Rating.stars(rating)
    }

    private var isRated: Bool {
        stars != nil || Rating.note(note) != nil
    }

    private var showsNote: Bool {
        stars != nil || saved != nil || !draft.isEmpty || isNoteFocused
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ratingTitle) {
                if let stars {
                    Text(L10n.ratingOfFive(stars))
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                }
                if stars != nil || saved != nil {
                    LedgerSectionAction(
                        title: L10n.ratingRemove,
                        accessibilityLabel: L10n.ratingRemoveSpoken,
                        action: remove
                    )
                } else if let removed {
                    LedgerSectionAction(title: L10n.ratingUndo) { restore(removed) }
                }
            }
            StarRating(stars: stars, label: L10n.ratingTitle) {
                removed = nil
                onEdit(.stars($0))
            }
            .padding(.top, 4)
            if showsNote {
                LedgerTextArea(title: L10n.ratingNote, text: $draft, prompt: L10n.ratingNotePlaceholder)
                    .focused($isNoteFocused)
                    .accessibilityIdentifier("rating.note")
                    .padding(.top, 8)
            }
        }
        .onChange(of: draft) { _, text in
            let clipped = Rating.clipped(text)
            if clipped != text {
                draft = clipped
            }
            scheduleCommit()
        }
        .onChange(of: note) { _, received in
            saved = Rating.note(received)
            if !isNoteFocused, Rating.note(draft) != saved {
                draft = received ?? ""
            }
        }
        .onChange(of: isRated) { _, rated in
            if rated { removed = nil }
        }
        .onChange(of: isNoteFocused) { _, focused in
            if !focused { commit() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { commit() }
        }
        .onDisappear { commit() }
    }

    private func remove() {
        guard removed == nil else { return }
        commitTask?.cancel()
        commitTask = nil
        removed = RatingPatch.verdict(stars: stars, note: draft)
        draft = ""
        saved = nil
        isNoteFocused = false
        onEdit(.verdict(stars: nil, note: nil))
    }

    /// The verdict stays in `removed` until the stars are back, or the action would
    /// be gone for a moment and the VoiceOver focus with it.
    private func restore(_ verdict: RatingPatch) {
        saved = verdict.ratingNote ?? nil
        draft = saved ?? ""
        onEdit(verdict)
    }

    private func scheduleCommit() {
        commitTask?.cancel()
        guard Rating.note(draft) != saved else { return }
        commitTask = Task {
            try? await Task.sleep(for: Self.noteDebounce)
            guard !Task.isCancelled else { return }
            commit()
        }
    }

    private func commit() {
        commitTask?.cancel()
        commitTask = nil
        let edited = Rating.note(draft)
        guard edited != saved else { return }
        saved = edited
        onEdit(.note(edited))
    }
}
