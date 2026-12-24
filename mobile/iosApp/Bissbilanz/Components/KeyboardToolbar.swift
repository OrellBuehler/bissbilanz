import SwiftUI

extension View {
    /// Finishing touches every native data-entry form gets: a "Done" button
    /// above the keyboard (decimal and number pads have no return key, so this
    /// is the only way to dismiss them) plus interactive swipe-to-dismiss while
    /// scrolling the form. Attach to the `Form`, `List`, or `ScrollView` of an editing sheet.
    /// `withIcon` shows a keyboard glyph instead of the word, where "Done" means something else.
    func keyboardDismissable(withIcon: Bool = false) -> some View {
        scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button {
                        UIApplication.shared.sendAction(
                            #selector(UIResponder.resignFirstResponder),
                            to: nil,
                            from: nil,
                            for: nil
                        )
                    } label: {
                        if withIcon {
                            Image(systemName: "keyboard.chevron.compact.down")
                                .accessibilityLabel(L10n.trainingHideKeyboard)
                        } else {
                            Text(L10n.done)
                        }
                    }
                    .fontWeight(.semibold)
                }
            }
    }
}
