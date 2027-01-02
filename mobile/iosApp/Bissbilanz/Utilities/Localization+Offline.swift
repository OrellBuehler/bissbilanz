import Foundation

// Strings for what waits on the device while the server cannot be reached and
// for copies shown meanwhile. Same wording as the web client and Android. Kept
// in their own file for the same merge-conflict reason as
// `Localization+Claude.swift`.
extension L10n {
    static var offlineWaiting: String {
        localized("offline_waiting", en: "Waiting to be sent", de: "Wartet auf den Versand")
    }

    static var offlineWaitingHint: String {
        localized(
            "offline_waiting_hint",
            en: "Kept on this device. It goes out on its own once the server can be reached.",
            de: "Auf diesem Gerät gespeichert. Wird von selbst gesendet, sobald der Server erreichbar ist."
        )
    }

    static var offlinePhotoRefused: String {
        localized(
            "offline_photo_refused",
            en: "A photo could not be saved because the server did not accept it.",
            de: "Ein Foto konnte nicht gespeichert werden, weil der Server es nicht angenommen hat."
        )
    }

    static var offlineSavedCopy: String {
        localized(
            "offline_chat_copy",
            en: "Saved copy. Anything new shows up once the server can be reached.",
            de: "Gespeicherte Kopie. Neues erscheint, sobald der Server erreichbar ist."
        )
    }

    static var offlineChatMissing: String {
        localized(
            "offline_chat_no_copy",
            en: "This chat isn't saved on this device. You can write anyway: your message is sent later.",
            de: "Dieser Chat ist nicht auf diesem Gerät gespeichert. Du kannst trotzdem schreiben: " +
                "Deine Nachricht wird später gesendet."
        )
    }

    static var offlineChatRefused: String {
        localized(
            "offline_chat_refused",
            en: "A chat message could not be sent",
            de: "Eine Chatnachricht konnte nicht gesendet werden"
        )
    }

    static var offlineMealKept: String {
        localized(
            "offline_task_kept",
            en: "Saved on this device. It is sent once the server can be reached.",
            de: "Auf diesem Gerät gespeichert. Wird gesendet, sobald der Server erreichbar ist."
        )
    }

    static var offlineChangeKept: String {
        localized(
            "offline_task_change_kept",
            en: "Your change is saved on this device. It is sent once the server can be reached.",
            de: "Deine Änderung ist auf diesem Gerät gespeichert. " +
                "Sie wird gesendet, sobald der Server erreichbar ist."
        )
    }

    static var offlineMealRefused: String {
        localized(
            "offline_task_refused_reason",
            en: "The server did not accept this meal. Send it again or discard it.",
            de: "Der Server hat diese Mahlzeit nicht angenommen. Sende sie noch einmal oder verwirf sie."
        )
    }

    static var offlineReplyRefused: String {
        localized(
            "offline_reply_refused",
            en: "A reply to Claude could not be sent",
            de: "Eine Antwort an Claude konnte nicht gesendet werden"
        )
    }

    static var offlineChangeRefused: String {
        localized(
            "offline_change_refused",
            en: "A change to an AI task could not be saved",
            de: "Eine Änderung an einer KI-Aufgabe konnte nicht gespeichert werden"
        )
    }

    static var offlineTaskChanged: String {
        localized(
            "offline_task_conflict",
            en: "This task was changed elsewhere. The list has been refreshed.",
            de: "Diese Aufgabe wurde anderswo geändert. Die Liste wurde aktualisiert."
        )
    }

    /// Diary changes, chat messages and meals still on the device at sign-out.
    static func signOutUnsentWarning(_ count: Int) -> String {
        localized(
            "unsent_sign_out_message",
            en: count == 1
                ? "1 change or message has not been sent yet. Signing out removes it from this device."
                : "\(count.formatted()) changes and messages have not been sent yet. " +
                "Signing out removes them from this device.",
            de: count == 1
                ? "1 Änderung oder Nachricht wurde noch nicht gesendet. " +
                "Beim Abmelden wird sie von diesem Gerät entfernt."
                : "\(count.formatted()) Änderungen und Nachrichten wurden noch nicht gesendet. " +
                "Beim Abmelden werden sie von diesem Gerät entfernt."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
