package com.bissbilanz.auth

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.UpdateGate
import com.bissbilanz.api.applyClientVersionHeaders
import com.bissbilanz.api.installUpdateGate
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.util.Failures
import io.ktor.client.*
import io.ktor.client.call.*
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.*
import io.ktor.client.plugins.contentnegotiation.*
import io.ktor.client.request.*
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.*
import io.ktor.serialization.kotlinx.json.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlin.concurrent.Volatile
import kotlin.time.Clock

sealed class AuthState {
    data object Loading : AuthState()

    data object Unauthenticated : AuthState()

    data object Authenticated : AuthState()

    data object Refreshing : AuthState()

    data object SessionExpired : AuthState()
}

@Serializable
data class TokenResponse(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("token_type") val tokenType: String,
    @SerialName("expires_in") val expiresIn: Int,
)

@Serializable
data class LoginProvidersResponse(
    val providers: List<String>,
    /** Whether the server has accounts of its own, with a username and password. */
    val localAccounts: Boolean = false,
    val passkeys: Boolean = false,
) {
    /** What the app offers a button for: the providers, then the server's own sign-in page. */
    val signInOptions: List<String>
        get() =
            providers +
                when {
                    localAccounts -> listOf(LOCAL)
                    passkeys -> listOf(PASSKEY)
                    else -> emptyList()
                }

    companion object {
        /** The server's own page, for a password or a passkey. */
        const val LOCAL = "local"

        /** The same page on a server without accounts of its own: it only takes a passkey. */
        const val PASSKEY = "passkey"
    }
}

class AuthManager(
    private val serverConfig: ServerConfig,
    private val secureStorage: SecureStorage,
    private val json: Json = Json { ignoreUnknownKeys = true },
    private val clientPlatform: String = "android",
    private val clientVersion: String? = null,
    private val updateGate: UpdateGate = UpdateGate(),
    engine: HttpClientEngine = com.bissbilanz.createHttpEngine(),
    private val nowMs: () -> Long = { Clock.System.now().toEpochMilliseconds() },
) {
    private val _authState = MutableStateFlow<AuthState>(AuthState.Loading)
    val authState: StateFlow<AuthState> = _authState.asStateFlow()

    private val client =
        HttpClient(engine) {
            install(ContentNegotiation) {
                json(this@AuthManager.json)
            }
            installUpdateGate({ serverConfig.current }, updateGate)
            defaultRequest {
                applyClientVersionHeaders(clientPlatform, clientVersion)
            }
        }

    private val refreshMutex = Mutex()

    @Volatile
    private var refreshBlockedUntilMs = 0L

    @Volatile
    private var transientRefreshFailures = 0

    @Volatile
    private var pendingState: String? = null

    @Volatile
    private var pendingCodeVerifier: String? = null

    /** Runs after the stored access token was deleted, so the client that cached it forgets it. */
    @Volatile
    var onTokensCleared: (() -> Unit)? = null

    companion object {
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"

        // The login runs in a browser tab; the app process can die before the callback
        // comes back, so the attempt's state and PKCE verifier are kept on disk too.
        private const val KEY_PENDING_STATE = "oauth_pending_state"
        private const val KEY_PENDING_CODE_VERIFIER = "oauth_pending_code_verifier"
        private const val REFRESH_BACKOFF_BASE_MS = 2_000L
        private const val REFRESH_BACKOFF_CAP_MS = 60_000L
        private const val DEFAULT_RETRY_AFTER_MS = 60_000L
        private const val MAX_RETRY_AFTER_MS = 300_000L
        private const val MIN_RETRY_AFTER_MS = 1_000L
    }

    fun initialize() {
        val token = secureStorage.load(KEY_ACCESS_TOKEN)
        _authState.value = if (token != null) AuthState.Authenticated else AuthState.Unauthenticated
    }

    /** Whether a sign-in (an access or a refresh token) is stored for the current server. */
    fun hasStoredTokens(): Boolean = secureStorage.load(KEY_ACCESS_TOKEN) != null || secureStorage.load(KEY_REFRESH_TOKEN) != null

    fun injectTestToken(token: String) {
        secureStorage.save(KEY_ACCESS_TOKEN, token)
        _authState.value = AuthState.Authenticated
    }

    fun buildLoginUrl(
        state: String,
        provider: String = "infomaniak",
    ): String {
        val verifier = Pkce.generateVerifier()
        pendingState = state
        pendingCodeVerifier = verifier
        secureStorage.save(KEY_PENDING_STATE, state)
        secureStorage.save(KEY_PENDING_CODE_VERIFIER, verifier)
        val challenge = Pkce.challengeFor(verifier)
        val page = if (provider == LoginProvidersResponse.PASSKEY) LoginProvidersResponse.LOCAL else provider
        return "${serverConfig.current}/api/auth/mobile/login?state=$state&provider=$page" +
            "&code_challenge=$challenge&code_challenge_method=S256"
    }

    /** The [LoginProvidersResponse.signInOptions] of the server, or null when the request fails. */
    suspend fun fetchLoginProviders(): List<String>? =
        try {
            val httpResponse = client.get("${serverConfig.current}/api/auth/providers")
            // A proxy's 502 mid-deploy has no JSON body to read (BISSBILANZ-4N).
            if (!httpResponse.status.isSuccess()) throw httpResponse.failure("GET /api/auth/providers")
            val response: LoginProvidersResponse = httpResponse.body()
            response.signInOptions
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Failures.report(e)
            null
        }

    fun validateState(state: String?): Boolean {
        val expected = pendingState ?: secureStorage.load(KEY_PENDING_STATE)
        // Only a matching callback consumes the login attempt: a stray or forged
        // callback URL must not cancel the login the user is in the middle of.
        val valid = state != null && expected != null && state == expected
        if (valid) {
            pendingState = null
            secureStorage.delete(KEY_PENDING_STATE)
        }
        return valid
    }

    suspend fun handleCallback(code: String): Boolean {
        val codeVerifier = pendingCodeVerifier ?: secureStorage.load(KEY_PENDING_CODE_VERIFIER)
        pendingCodeVerifier = null
        secureStorage.delete(KEY_PENDING_CODE_VERIFIER)
        return try {
            val httpResponse =
                client.post("${serverConfig.current}/api/auth/mobile/token") {
                    contentType(ContentType.Application.Json)
                    setBody(listOfNotNull("code" to code, codeVerifier?.let { "code_verifier" to it }).toMap())
                }
            if (!httpResponse.status.isSuccess()) throw httpResponse.failure("POST /api/auth/mobile/token")
            val response: TokenResponse = httpResponse.body()

            secureStorage.save(KEY_ACCESS_TOKEN, response.accessToken)
            response.refreshToken?.let { secureStorage.save(KEY_REFRESH_TOKEN, it) }
            clearRefreshBlock()
            _authState.value = AuthState.Authenticated
            true
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Failures.report(e)
            false
        }
    }

    suspend fun getAccessToken(): String? = secureStorage.load(KEY_ACCESS_TOKEN)

    suspend fun refreshToken(): Boolean {
        val tokenBeforeLock = secureStorage.load(KEY_ACCESS_TOKEN)

        return refreshMutex.withLock {
            val tokenAfterLock = secureStorage.load(KEY_ACCESS_TOKEN)
            if (tokenAfterLock != null && tokenAfterLock != tokenBeforeLock) {
                return@withLock true
            }

            if (nowMs() < refreshBlockedUntilMs) return@withLock false

            val refreshToken = secureStorage.load(KEY_REFRESH_TOKEN) ?: return@withLock false

            val stateBeforeRefresh = _authState.value
            _authState.value = AuthState.Refreshing
            try {
                val httpResponse =
                    client.post("${serverConfig.current}/api/auth/mobile/token") {
                        contentType(ContentType.Application.Json)
                        setBody(mapOf("refresh_token" to refreshToken))
                    }

                val status = httpResponse.status.value

                // Only an explicit rejection of the refresh token ends the session.
                // A 5xx (server down, proxy 502) is transient: keep the tokens and let
                // the next API call retry. Mirrors iosApp/API/AuthManager.performRefresh.
                if (status == 400 || status == 401 || status == 403) {
                    deleteAccessToken()
                    secureStorage.delete(KEY_REFRESH_TOKEN)
                    clearRefreshBlock()
                    _authState.value = AuthState.SessionExpired
                    return@withLock false
                }

                if (status !in 200..299) {
                    blockRefresh(if (status == 429) retryAfterMs(httpResponse) else null)
                    _authState.compareAndSet(AuthState.Refreshing, stateBeforeRefresh)
                    return@withLock false
                }

                val response: TokenResponse = httpResponse.body()
                secureStorage.save(KEY_ACCESS_TOKEN, response.accessToken)
                response.refreshToken?.let { secureStorage.save(KEY_REFRESH_TOKEN, it) }
                clearRefreshBlock()
                _authState.value = AuthState.Authenticated
                true
            } catch (e: Exception) {
                // Transport-level failure (offline, DNS, timeout) or a malformed body —
                // never the server rejecting the token, which is handled above. Keeping
                // the tokens means a network hiccup can't permanently sign the user out;
                // the caller's request fails and the next one retries the refresh.
                // compareAndSet so a logout() or initialize() that raced this refresh
                // keeps the state it just set.
                _authState.compareAndSet(AuthState.Refreshing, stateBeforeRefresh)
                if (e is kotlinx.coroutines.CancellationException) throw e
                blockRefresh(null)
                Failures.report(e)
                false
            }
        }
    }

    private suspend fun HttpResponse.failure(request: String): ApiException {
        val body = bodyAsText()
        return ApiException("$request failed: HTTP ${status.value} $body", status.value, this, body)
    }

    private fun retryAfterMs(response: HttpResponse): Long {
        val seconds = response.headers[HttpHeaders.RetryAfter]?.trim()?.toLongOrNull()
        return if (seconds != null && seconds > 0) {
            (seconds * 1000).coerceIn(MIN_RETRY_AFTER_MS, MAX_RETRY_AFTER_MS)
        } else {
            DEFAULT_RETRY_AFTER_MS
        }
    }

    private fun blockRefresh(serverRetryAfterMs: Long?) {
        transientRefreshFailures++
        val delayMs =
            serverRetryAfterMs
                ?: minOf(
                    REFRESH_BACKOFF_BASE_MS shl (transientRefreshFailures - 1).coerceAtMost(10),
                    REFRESH_BACKOFF_CAP_MS,
                )
        refreshBlockedUntilMs = nowMs() + delayMs
    }

    private fun clearRefreshBlock() {
        transientRefreshFailures = 0
        refreshBlockedUntilMs = 0L
    }

    private fun deleteAccessToken() {
        secureStorage.delete(KEY_ACCESS_TOKEN)
        onTokensCleared?.invoke()
    }

    fun clearSessionExpired() {
        if (_authState.value is AuthState.SessionExpired) {
            _authState.value = AuthState.Unauthenticated
        }
    }

    /** Forgets the login attempt [buildLoginUrl] started, e.g. after the user cancelled it. */
    fun clearPendingLogin() {
        pendingState = null
        pendingCodeVerifier = null
        secureStorage.delete(KEY_PENDING_STATE)
        secureStorage.delete(KEY_PENDING_CODE_VERIFIER)
    }

    fun logout() {
        deleteAccessToken()
        secureStorage.delete(KEY_REFRESH_TOKEN)
        clearPendingLogin()
        clearRefreshBlock()
        _authState.value = AuthState.Unauthenticated
    }

    fun close() {
        client.close()
    }
}
