package com.bissbilanz.server

import com.bissbilanz.auth.LoginProvidersResponse
import com.bissbilanz.createHttpEngine
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.get
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/** What `/api/health` of a server said. [version] is empty when the server did not report one. */
sealed interface ServerHealth {
    data class Healthy(
        val version: String,
    ) : ServerHealth

    data object Unreachable : ServerHealth

    data object Redirects : ServerHealth

    data class NotBissbilanz(
        val reason: String,
    ) : ServerHealth
}

sealed interface ServerCheckResult {
    data class Usable(
        val host: String,
        val version: String,
        /** [LoginProvidersResponse.signInOptions] */
        val providers: List<String>,
    ) : ServerCheckResult

    data object Unreachable : ServerCheckResult

    data object Redirects : ServerCheckResult

    data class NotBissbilanz(
        val reason: String,
    ) : ServerCheckResult

    data class TooOld(
        val version: String,
        val minimum: String,
    ) : ServerCheckResult

    data object NoProviders : ServerCheckResult
}

/**
 * Asks a server whether this app can use it. Only ever pointed at an address the user typed in. The
 * official server is never held to [minimumVersion]: its address is checked with
 * `requireMinimumVersion = false`. Requests carry no sign-in and no client headers.
 */
class ServerChecker(
    private val json: Json = Json { ignoreUnknownKeys = true },
    private val minimumVersion: String = MIN_SERVER_VERSION,
    engineFactory: () -> HttpClientEngine = { createHttpEngine() },
) {
    private val client by lazy {
        HttpClient(engineFactory()) {
            followRedirects = false
            install(HttpTimeout) {
                requestTimeoutMillis = 15_000
                connectTimeoutMillis = 10_000
            }
        }
    }

    /** `GET /api/health`: a Bissbilanz server answers `{ "status": "ok", "version": … }`. */
    suspend fun health(url: String): ServerHealth {
        val response =
            try {
                client.get("$url/api/health")
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                return ServerHealth.Unreachable
            }
        statusProblem(response)?.let { return it }
        val body =
            when (val read = readObject(response)) {
                is ObjectRead.Parsed -> read.value
                is ObjectRead.Unreadable -> return ServerHealth.NotBissbilanz(read.reason)
            }
        val status = (body["status"] as? JsonPrimitive)?.contentOrNull
        if (status == "degraded") return ServerHealth.Unreachable
        if (!response.status.isSuccess() || status != "ok") {
            return ServerHealth.NotBissbilanz("HTTP ${response.status.value}, status $status")
        }
        return ServerHealth.Healthy((body["version"] as? JsonPrimitive)?.contentOrNull.orEmpty())
    }

    /**
     * Health, a supported version and at least one way to create an account, in that order. The version is
     * only enforced while [requireMinimumVersion] is set.
     */
    suspend fun check(
        url: String,
        requireMinimumVersion: Boolean = true,
    ): ServerCheckResult {
        val version =
            when (val health = health(url)) {
                is ServerHealth.Healthy -> health.version
                ServerHealth.Unreachable -> return ServerCheckResult.Unreachable
                ServerHealth.Redirects -> return ServerCheckResult.Redirects
                is ServerHealth.NotBissbilanz -> return ServerCheckResult.NotBissbilanz(health.reason)
            }
        if (requireMinimumVersion && !serverVersionSupported(version, minimumVersion)) {
            return ServerCheckResult.TooOld(version, minimumVersion)
        }
        val response =
            try {
                client.get("$url/api/auth/providers")
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                return ServerCheckResult.Unreachable
            }
        when (statusProblem(response)) {
            ServerHealth.Redirects -> return ServerCheckResult.Redirects
            ServerHealth.Unreachable -> return ServerCheckResult.Unreachable
            else -> Unit
        }
        if (!response.status.isSuccess()) return ServerCheckResult.NotBissbilanz("providers: HTTP ${response.status.value}")
        val signIn =
            try {
                json.decodeFromString<LoginProvidersResponse>(response.bodyAsText())
            } catch (e: kotlinx.serialization.SerializationException) {
                return ServerCheckResult.NotBissbilanz("providers: ${e.message}")
            }
        if (signIn.providers.isEmpty() && !signIn.localAccounts) return ServerCheckResult.NoProviders
        return ServerCheckResult.Usable(ServerUrl.hostOf(url), version, signIn.signInOptions)
    }

    /** A redirect (the address is not the server's own) or a proxy that has no server behind it. */
    private fun statusProblem(response: HttpResponse): ServerHealth? =
        when (response.status.value) {
            in 300..399 -> ServerHealth.Redirects
            502, 503, 504 -> ServerHealth.Unreachable
            else -> null
        }

    private sealed interface ObjectRead {
        data class Parsed(
            val value: JsonObject,
        ) : ObjectRead

        data class Unreadable(
            val reason: String,
        ) : ObjectRead
    }

    private suspend fun readObject(response: HttpResponse): ObjectRead =
        try {
            ObjectRead.Parsed(json.parseToJsonElement(response.bodyAsText()).jsonObject)
        } catch (e: kotlinx.serialization.SerializationException) {
            ObjectRead.Unreadable("not JSON: ${e.message}")
        } catch (e: IllegalArgumentException) {
            ObjectRead.Unreadable("not an object: ${e.message}")
        }
}
