package com.bissbilanz.android.ui.screens

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.util.Base64
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.recap.RecapHostMessage
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.RecapColors
import com.bissbilanz.android.ui.util.shareFile
import com.bissbilanz.android.ui.viewmodels.RecapViewModel
import com.bissbilanz.recap.RecapCalendar
import com.bissbilanz.recap.RecapLoad
import com.bissbilanz.server.ServerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import java.io.File

/** The address of the page that draws a review, in the language the app is shown in. */
fun recapPageUrl(
    server: String,
    language: String,
): String = server.trimEnd('/') + (if (language == "de") "/de" else "") + "/embed/recap"

/**
 * A yearly review: the web story in a web view. The app loads the data and hands it to the page,
 * which needs no sign-in and never sees a token.
 */
@Composable
fun RecapScreen(
    year: Int,
    navController: NavController,
) {
    val viewModel: RecapViewModel = koinViewModel()
    val serverConfig: ServerConfig = koinInject()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val close: () -> Unit = { navController.popBackStack() }
    var pageReady by remember { mutableStateOf(false) }

    LaunchedEffect(year) { viewModel.load(year) }
    LightSystemBarIcons()

    Box(
        modifier =
            Modifier
                .fillMaxSize()
                .background(RecapColors.ink)
                .windowInsetsPadding(WindowInsets.safeDrawing),
    ) {
        when (val current = state) {
            is RecapLoad.Ready -> {
                RecapPage(
                    url = recapPageUrl(serverConfig.current, stringResource(R.string.content_language)),
                    payload = current.payload,
                    onMessage = { message ->
                        when (message) {
                            RecapHostMessage.Ready -> pageReady = true
                            RecapHostMessage.Close -> close()
                            is RecapHostMessage.Share -> scope.launch { shareCard(context, message) }
                            else -> viewModel.onMessage(message)
                        }
                    },
                    onFailed = {
                        pageReady = false
                        viewModel.pageFailed(it)
                    },
                )
                if (!pageReady) RecapNotice(onClose = close)
            }

            RecapLoad.Missing ->
                RecapNotice(
                    title = stringResource(R.string.recap_missing_title),
                    text = stringResource(R.string.recap_missing_body, RecapCalendar.MIN_LOGGED_DAYS),
                    onClose = close,
                )

            RecapLoad.Failed ->
                RecapNotice(
                    title = stringResource(R.string.recap_failed_title),
                    text = stringResource(R.string.recap_failed_body),
                    onRetry = { viewModel.load(year) },
                    onClose = close,
                )

            null -> RecapNotice(onClose = close)
        }
    }
}

private suspend fun shareCard(
    context: Context,
    message: RecapHostMessage.Share,
) {
    val file =
        withContext(Dispatchers.IO) {
            val directory = File(context.cacheDir, "exports").apply { mkdirs() }
            File(directory, File(message.name).name).apply { writeBytes(Base64.decode(message.image, Base64.DEFAULT)) }
        }
    shareFile(context, file, "image/png", excludeOwnApp = true)
}

private class RecapBridge(
    private val webView: WebView,
    private val onMessage: (RecapHostMessage) -> Unit,
) {
    @JavascriptInterface
    fun postMessage(text: String) {
        val message = RecapHostMessage.parse(text) ?: return
        webView.post { onMessage(message) }
    }
}

private class RecapPageClient(
    private val url: String,
    private val onFailed: (String) -> Unit,
) : WebViewClient() {
    override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest,
    ): Boolean {
        if (request.url.toString() == url) return false
        if (request.isForMainFrame) onFailed("redirected")
        return true
    }

    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError,
    ) {
        if (request.isForMainFrame) onFailed("error ${error.errorCode}")
    }

    override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: WebResourceResponse,
    ) {
        if (request.isForMainFrame) onFailed("HTTP ${errorResponse.statusCode}")
    }

    override fun onRenderProcessGone(
        view: WebView,
        detail: RenderProcessGoneDetail,
    ): Boolean {
        onFailed("the web view stopped")
        return true
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun RecapPage(
    url: String,
    payload: String,
    onMessage: (RecapHostMessage) -> Unit,
    onFailed: (String) -> Unit,
) {
    val currentOnMessage by rememberUpdatedState(onMessage)
    val currentOnFailed by rememberUpdatedState(onFailed)
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                setBackgroundColor(Color.TRANSPARENT)
                isVerticalScrollBarEnabled = false
                overScrollMode = WebView.OVER_SCROLL_NEVER
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.textZoom = settings.textZoom.coerceAtMost(MAX_TEXT_ZOOM)
                // The box around it already keeps clear of the system bars.
                ViewCompat.setOnApplyWindowInsetsListener(this) { _, _ -> WindowInsetsCompat.CONSUMED }
                webViewClient = RecapPageClient(url) { currentOnFailed(it) }
                addJavascriptInterface(
                    RecapBridge(this) { message ->
                        if (message == RecapHostMessage.Ready) {
                            evaluateJavascript("window.recapHost.load(${JsonPrimitive(payload)})", null)
                        }
                        currentOnMessage(message)
                    },
                    "RecapAndroid",
                )
                loadUrl(url)
            }
        },
        onRelease = WebView::destroy,
    )
}

@Composable
private fun RecapNotice(
    onClose: () -> Unit,
    title: String? = null,
    text: String? = null,
    onRetry: (() -> Unit)? = null,
) {
    Box(modifier = Modifier.fillMaxSize().background(RecapColors.ink)) {
        IconButton(onClick = onClose, modifier = Modifier.align(Alignment.TopEnd).padding(6.dp)) {
            Icon(Icons.Default.Close, contentDescription = stringResource(R.string.tip_dismiss), tint = RecapColors.paper)
        }
        Column(
            modifier = Modifier.align(Alignment.Center).padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (title == null) {
                CircularProgressIndicator(color = RecapColors.paper)
            } else {
                Text(title, style = Ledger.type.title, color = RecapColors.paper, textAlign = TextAlign.Center)
            }
            text?.let { Text(it, style = Ledger.type.body, color = RecapColors.paper, textAlign = TextAlign.Center) }
            onRetry?.let {
                TextButton(onClick = it) {
                    Text(stringResource(R.string.recap_retry), style = Ledger.type.body, color = RecapColors.sky)
                }
            }
        }
    }
}

/** The review is dark behind the system bars in both themes. */
@Composable
private fun LightSystemBarIcons() {
    val window = LocalActivity.current?.window ?: return
    DisposableEffect(window) {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        val status = controller.isAppearanceLightStatusBars
        val navigation = controller.isAppearanceLightNavigationBars
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false
        onDispose {
            controller.isAppearanceLightStatusBars = status
            controller.isAppearanceLightNavigationBars = navigation
        }
    }
}

private const val MAX_TEXT_ZOOM = 115
