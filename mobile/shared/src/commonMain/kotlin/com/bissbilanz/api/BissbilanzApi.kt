package com.bissbilanz.api

import com.bissbilanz.auth.AuthManager
import com.bissbilanz.createHttpEngine
import com.bissbilanz.server.ServerConfig
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.api.createClientPlugin
import io.ktor.client.plugins.auth.Auth
import io.ktor.client.plugins.auth.clearAuthTokens
import io.ktor.client.plugins.auth.providers.BearerTokens
import io.ktor.client.plugins.auth.providers.bearer
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.url
import io.ktor.client.statement.request
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.Url
import io.ktor.http.contentType
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json

/**
 * The Bissbilanz HTTP API. The endpoints live in the per-domain interfaces below (one file
 * each); this class owns the HTTP client and mixes them together.
 */
class BissbilanzApi(
    private val serverConfig: ServerConfig,
    authManager: AuthManager,
    override val json: Json =
        Json {
            ignoreUnknownKeys = true
            encodeDefaults = false
            isLenient = true
        },
    override val clientPlatform: String = "android",
    override val clientVersion: String? = null,
    updateGate: UpdateGate = UpdateGate(),
    engine: HttpClientEngine = createHttpEngine(),
) : AccountApi,
    FoodsApi,
    EntriesApi,
    RecipesApi,
    PreferencesApi,
    WeightApi,
    FastingApi,
    SupplementsApi,
    StatsApi,
    DayPropertiesApi,
    SleepApi,
    RemindersApi,
    TrainingApi,
    AiTasksApi,
    ImagesApi,
    FoodPackageApi,
    ChatApi,
    RecapApi,
    MealPlanApi,
    ShoppingApi {
    override val baseUrl: String get() = serverConfig.current

    override val client =
        HttpClient(engine) {
            install(ContentNegotiation) {
                json(this@BissbilanzApi.json)
            }
            install(HttpTimeout) {
                requestTimeoutMillis = 30_000
                connectTimeoutMillis = 10_000
            }
            installUpdateGate({ serverConfig.current }, updateGate)
            // Widgets and the sync queue keep running in the background after the session
            // ended. Without a stored sign-in the server can only answer 401, so fail here.
            install(
                createClientPlugin("RequireSignIn") {
                    onRequest { request, _ ->
                        if (request.url.host == Url(serverConfig.current).host && !authManager.hasStoredTokens()) {
                            throw UnauthorizedException()
                        }
                    }
                },
            )
            install(Auth) {
                bearer {
                    cacheTokens = false
                    loadTokens {
                        val token = authManager.getAccessToken() ?: return@loadTokens null
                        BearerTokens(token, "")
                    }
                    refreshTokens {
                        val current = authManager.getAccessToken()
                        if (current != null && response.request.headers[HttpHeaders.Authorization] != "Bearer $current") {
                            return@refreshTokens BearerTokens(current, "")
                        }
                        if (!authManager.refreshToken()) throw UnauthorizedException()
                        val token = authManager.getAccessToken() ?: throw UnauthorizedException()
                        BearerTokens(token, "")
                    }
                    sendWithoutRequest { request ->
                        request.url.host == Url(serverConfig.current).host
                    }
                }
            }
            defaultRequest {
                url(serverConfig.current)
                contentType(ContentType.Application.Json)
            }
        }

    init {
        authManager.onTokensCleared = { client.clearAuthTokens() }
    }

    fun close() {
        client.close()
    }
}
