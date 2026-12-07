import SwiftUI
import UIKit

extension View {
    /// The long-press menu of a message: Copy, and Select text, which opens
    /// the same text in a sheet where any part of it can be selected. The
    /// text is built when an item is chosen.
    func chatCopyMenu(isEnabled: Bool = true, text: @escaping () -> String) -> some View {
        modifier(ChatCopyMenu(isEnabled: isEnabled, text: text))
    }
}

private struct ChatCopyMenu: ViewModifier {
    let isEnabled: Bool
    let text: () -> String

    @State private var selection: ChatTextSelection?

    func body(content: Content) -> some View {
        content
            .contextMenu {
                if isEnabled {
                    Button {
                        UIPasteboard.general.string = text()
                    } label: {
                        Label(L10n.chatCopy, systemImage: "doc.on.doc")
                    }
                    Button {
                        selection = ChatTextSelection(text: text())
                    } label: {
                        Label(L10n.chatSelectText, systemImage: "character.cursor.ibeam")
                    }
                }
            }
            .sheet(item: $selection) { selection in
                ChatSelectTextSheet(text: selection.text)
                    .ledgerSheet()
            }
    }
}

private struct ChatTextSelection: Identifiable {
    let id = UUID()
    let text: String
}

/// "Select text": a message as it is copied (`ChatCopyText`), in a sheet
/// where any part of it can be selected, as common chat apps offer it.
struct ChatSelectTextSheet: View {
    let text: String

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            LedgerScreenHeader(title: L10n.chatSelectText) {
                Button(L10n.close) { dismiss() }
                    .buttonStyle(.ledgerQuiet)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            ChatSelectableText(text: text)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .ledgerScreenBackground()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

/// Read-only text that scrolls and selects like a note: SwiftUI's own text
/// selection takes a whole block at once on most of the iOS versions the app
/// runs on.
private struct ChatSelectableText: UIViewRepresentable {
    let text: String

    func makeUIView(context _: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = true
        view.backgroundColor = .clear
        view.adjustsFontForContentSizeCategory = true
        view.textContainer.lineFragmentPadding = 0
        view.textContainerInset = UIEdgeInsets(
            top: 0,
            left: Ledger.Metric.screenPadding,
            bottom: 24,
            right: Ledger.Metric.screenPadding
        )
        return view
    }

    func updateUIView(_ view: UITextView, context _: Context) {
        view.font = LedgerType.body.uiFont
        view.textColor = Ledger.UI.ink
        if view.text != text {
            view.text = text
        }
    }
}
