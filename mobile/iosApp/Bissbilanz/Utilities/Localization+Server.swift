import Foundation

// Strings for choosing a self-hosted server, moving an account to another one
// and the sign-in refusals a server can answer with.
extension L10n {
    static var serverLabel: String {
        localized("server_label", en: "Server", de: "Server")
    }

    static func serverFooter(_ host: String) -> String {
        localized("server_footer", en: "Server · \(host)", de: "Server · \(host)")
    }

    static var serverSheetMessage: String {
        localized(
            "server_sheet_message",
            en: "Use your own Bissbilanz server instead of the official one. It has to run version "
                + "\(ServerUrl.minServerVersion) or newer.",
            de: "Verwende deinen eigenen Bissbilanz-Server statt des offiziellen. Er muss Version "
                + "\(ServerUrl.minServerVersion) oder neuer ausführen."
        )
    }

    static var serverAddress: String {
        localized("server_address", en: "Server address", de: "Serveradresse")
    }

    static var serverAddressPlaceholder: String {
        localized("server_address_placeholder", en: "food.example.com", de: "essen.beispiel.ch")
    }

    static var serverCheck: String {
        localized("server_check", en: "Check", de: "Prüfen")
    }

    static var serverChecking: String {
        localized("server_checking", en: "Checking…", de: "Wird geprüft…")
    }

    static var serverUse: String {
        localized("server_use", en: "Use this server", de: "Diesen Server verwenden")
    }

    static var serverUseDefault: String {
        localized("server_use_default", en: "Use the default server", de: "Standardserver verwenden")
    }

    static var serverResultVersion: String {
        localized("server_result_version", en: "Version", de: "Version")
    }

    static var serverResultSignIn: String {
        localized("server_result_sign_in", en: "Sign-in", de: "Anmeldung")
    }

    static func serverProviderName(_ id: String) -> String {
        switch id {
        case "infomaniak": "Infomaniak"
        case "google": "Google"
        case "apple": "Apple"
        case "local": localized("server_sign_in_password", en: "Password", de: "Passwort")
        case "passkey": localized("server_sign_in_passkey", en: "Passkey", de: "Passkey")
        default: id
        }
    }

    static var serverErrorEmpty: String {
        localized("server_error_empty", en: "Enter the address of your server.", de: "Gib die Adresse deines Servers ein.")
    }

    static var serverErrorInvalid: String {
        localized("server_error_invalid", en: "That is not a valid server address.", de: "Das ist keine gültige Serveradresse.")
    }

    static var serverErrorInsecure: String {
        localized("server_error_insecure", en: "The server has to use https.", de: "Der Server muss https verwenden.")
    }

    static var serverErrorUnreachable: String {
        localized(
            "server_error_unreachable",
            en: "Couldn't reach this server. Check the address and your connection.",
            de: "Dieser Server ist nicht erreichbar. Prüfe die Adresse und deine Verbindung."
        )
    }

    static var serverErrorNotBissbilanz: String {
        localized(
            "server_error_not_bissbilanz",
            en: "This doesn't look like a Bissbilanz server.",
            de: "Das sieht nicht nach einem Bissbilanz-Server aus."
        )
    }

    static func serverErrorTooOld(found: String, minimum: String) -> String {
        localized(
            "server_error_too_old",
            en: "This server runs version \(found). This app needs version \(minimum) or newer.",
            de: "Dieser Server läuft mit Version \(found). Diese App braucht Version \(minimum) oder neuer."
        )
    }

    static var serverErrorRedirects: String {
        localized(
            "server_error_redirects",
            en: "This address redirects. Enter the address it redirects to.",
            de: "Diese Adresse leitet weiter. Gib die Adresse ein, auf die sie weiterleitet."
        )
    }

    static var serverProvidersRetry: String {
        localized("server_providers_retry", en: "Try again", de: "Erneut versuchen")
    }

    static var serverErrorNoProviders: String {
        localized(
            "server_error_no_providers",
            en: "This server has no way to sign in set up.",
            de: "Auf diesem Server ist keine Anmeldemethode eingerichtet."
        )
    }

    static var serverChangeBlocked: String {
        localized(
            "server_change_blocked",
            en: "Sign out before you change the server.",
            de: "Melde dich ab, bevor du den Server wechselst."
        )
    }

    static var serverProvidersFailed: String {
        localized(
            "server_providers_failed",
            en: "Couldn't load this server's sign-in options.",
            de: "Die Anmeldeoptionen dieses Servers konnten nicht geladen werden."
        )
    }

    static var serverTooOldTitle: String {
        localized("server_too_old_title", en: "Server out of date", de: "Server veraltet")
    }

    static func serverTooOldNotice(found: String, minimum: String) -> String {
        localized(
            "server_too_old_notice",
            en: "Your server runs version \(found), this app needs \(minimum) or newer. Some things may not work until it is updated.",
            de: "Dein Server läuft mit Version \(found), diese App braucht \(minimum) oder neuer. Manches funktioniert womöglich erst nach einem Update."
        )
    }

    static var signInSignupClosed: String {
        localized(
            "sign_in_signup_closed",
            en: "This server doesn't accept new accounts for this email.",
            de: "Dieser Server nimmt für diese E-Mail-Adresse keine neuen Konten an."
        )
    }

    static var moveServer: String {
        localized("move_server", en: "Move to another server", de: "Auf einen anderen Server umziehen")
    }

    static var moveServerMessage: String {
        localized(
            "move_server_message",
            en: "Your data is saved on this iPhone first. Then you sign in on the other server, and it receives "
                + "everything. Until then the app works without an account, and if you cancel nothing is lost. "
                + "If you keep your account here and later sign in to this server again, choose its data over "
                + "uploading these: uploading would duplicate everything.",
            de: "Deine Daten werden zuerst auf diesem iPhone gesichert. Danach meldest du dich auf dem anderen "
                + "Server an und er erhält alles. Bis dahin funktioniert die App ohne Konto, und wenn du abbrichst, "
                + "geht nichts verloren. Behältst du dein Konto hier und meldest dich später wieder bei diesem "
                + "Server an, wähle seine Daten statt dieser hochzuladen: Hochladen würde alles doppelt anlegen."
        )
    }

    static var migrationChoiceMovedBack: String {
        localized(
            "migration_choice_moved_back",
            en: "This data came from this same server, so uploading it would duplicate everything. "
                + "We recommend starting fresh with the data on the server.",
            de: "Diese Daten stammen von demselben Server, ein Hochladen würde alles doppelt anlegen. "
                + "Wir empfehlen, mit den Daten auf dem Server neu zu starten."
        )
    }

    static var migrationUseServerData: String {
        localized("migration_use_server_data", en: "Use the server's data", de: "Daten des Servers verwenden")
    }

    static func moveServerDeleteAccount(_ host: String) -> String {
        localized(
            "move_server_delete_account",
            en: "Delete my account on \(host)",
            de: "Mein Konto auf \(host) löschen"
        )
    }

    static var moveServerDeleteHint: String {
        localized(
            "move_server_delete_hint",
            en: "Off keeps your account and its data on the old server.",
            de: "Ausgeschaltet bleiben dein Konto und seine Daten auf dem alten Server erhalten."
        )
    }

    static var moveServerConfirm: String {
        localized("move_server_confirm", en: "Move my data", de: "Daten umziehen")
    }

    static var moveServerPending: String {
        localized(
            "move_server_pending",
            en: "Some changes haven't synced yet. Wait until they have, then try again.",
            de: "Einige Änderungen sind noch nicht synchronisiert. Warte, bis sie es sind, und versuche es dann erneut."
        )
    }

    static var moveServerFailed: String {
        localized(
            "move_server_failed",
            en: "The move didn't finish. Your account on the old server is unchanged. Please try again.",
            de: "Der Umzug wurde nicht abgeschlossen. Dein Konto auf dem alten Server ist unverändert. Bitte versuche es erneut."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
