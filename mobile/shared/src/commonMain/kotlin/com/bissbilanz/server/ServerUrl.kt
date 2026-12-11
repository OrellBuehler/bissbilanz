package com.bissbilanz.server

/** The oldest Bissbilanz server release this app talks to. */
const val MIN_SERVER_VERSION = "2.3.0"

enum class ServerUrlError { EMPTY, INVALID, INSECURE }

sealed interface ServerUrlResult {
    data class Accepted(
        val url: String,
    ) : ServerUrlResult

    data class Rejected(
        val error: ServerUrlError,
    ) : ServerUrlResult
}

/**
 * The rule for a server address typed by the user, pinned with iOS by
 * `tests/fixtures/shared/server-url.json`: scheme and host lowercased, a missing scheme becomes
 * https, path, query and fragment are dropped, the scheme's default port is dropped, user info
 * is invalid, and http is only accepted where [normalize] is told so (debug builds).
 */
object ServerUrl {
    private val schemePrefix = Regex("^([A-Za-z][A-Za-z0-9+.-]*)://")
    private val hostName = Regex("^[\\p{L}\\p{N}]([\\p{L}\\p{N}.-]*[\\p{L}\\p{N}])?$")
    private val ipv6Host = Regex("^\\[[0-9A-Fa-f:.]+\\]$")

    fun normalize(
        text: String,
        allowHttp: Boolean,
    ): ServerUrlResult {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return reject(ServerUrlError.EMPTY)

        val scheme: String
        val rest: String
        val match = schemePrefix.find(trimmed)
        if (match != null) {
            scheme = match.groupValues[1].lowercase()
            rest = trimmed.substring(match.value.length)
        } else {
            scheme = "https"
            rest = trimmed
        }
        if (scheme != "https" && scheme != "http") return reject(ServerUrlError.INVALID)

        val authority = rest.takeWhile { it != '/' && it != '?' && it != '#' }
        if (authority.contains('@')) return reject(ServerUrlError.INVALID)

        val host: String
        val port: String?
        if (authority.startsWith("[")) {
            val close = authority.indexOf(']')
            if (close < 0) return reject(ServerUrlError.INVALID)
            host = authority.substring(0, close + 1)
            val after = authority.substring(close + 1)
            if (after.isNotEmpty() && !after.startsWith(":")) return reject(ServerUrlError.INVALID)
            port = after.removePrefix(":").takeIf { after.isNotEmpty() }
        } else {
            val colon = authority.indexOf(':')
            host = if (colon < 0) authority else authority.substring(0, colon)
            port = if (colon < 0) null else authority.substring(colon + 1)
        }

        if (!hostName.matches(host) && !ipv6Host.matches(host)) return reject(ServerUrlError.INVALID)
        val portNumber =
            if (port == null) {
                null
            } else {
                if (port.isEmpty() || !port.all { it in '0'..'9' }) return reject(ServerUrlError.INVALID)
                port.toIntOrNull()?.takeIf { it in 1..65535 } ?: return reject(ServerUrlError.INVALID)
            }

        if (scheme == "http" && !allowHttp) return reject(ServerUrlError.INSECURE)

        val defaultPort = if (scheme == "https") 443 else 80
        val suffix = if (portNumber == null || portNumber == defaultPort) "" else ":$portNumber"
        return ServerUrlResult.Accepted("$scheme://${host.lowercase()}$suffix")
    }

    /** `host[:port]` of an address [normalize] accepted: what the app shows for a server. */
    fun hostOf(url: String): String = url.substringAfter("://").substringBefore('/')
}

private fun reject(error: ServerUrlError) = ServerUrlResult.Rejected(error)

private val versionPattern = Regex("^[vV]?(\\d+)\\.(\\d+)\\.(\\d+)(?:[-+].*)?$")

private fun parseVersion(text: String): List<Long>? {
    val match = versionPattern.find(text.trim()) ?: return null
    val parts = match.groupValues.drop(1).map { it.toLongOrNull() ?: return null }
    return parts
}

/**
 * Whether a server reporting [version] on `/api/health` is at least [minimum]. A leading `v` and a
 * pre-release or build suffix after the patch are ignored; a version that is not
 * `major.minor.patch` (`dev`, empty) is supported, as a build we cannot place is not refused.
 */
fun serverVersionSupported(
    version: String,
    minimum: String = MIN_SERVER_VERSION,
): Boolean {
    val actual = parseVersion(version) ?: return true
    val required = parseVersion(minimum) ?: return true
    for (i in 0 until 3) {
        if (actual[i] != required[i]) return actual[i] > required[i]
    }
    return true
}
