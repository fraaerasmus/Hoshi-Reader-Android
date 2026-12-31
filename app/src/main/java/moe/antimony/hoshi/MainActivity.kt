package moe.antimony.hoshi

import moe.antimony.hoshi.features.display.DisplayAccentSource
import moe.antimony.hoshi.features.reader.LocalReaderHardwareKeyHandler
import moe.antimony.hoshi.features.reader.ReaderSettingsHostError
import moe.antimony.hoshi.features.reader.ReaderSettingsHostViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.appcompat.app.AppCompatActivity
import moe.antimony.hoshi.ui.theme.SystemThemeObserver
import moe.antimony.hoshi.ui.theme.nativeThemeReady
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import moe.antimony.hoshi.features.dictionary.PendingDictionaryLookupRequest
import moe.antimony.hoshi.features.reader.ReaderJoystickDpad
import moe.antimony.hoshi.features.reader.usesDarkInterface
import moe.antimony.hoshi.features.reader.usesDarkSystemBarIcons
import moe.antimony.hoshi.features.sasayaki.SasayakiPlaybackReturnAction
import moe.antimony.hoshi.features.sasayaki.SasayakiPlaybackReturnBookIdExtra
import moe.antimony.hoshi.features.sync.SyncAttachPrompt
import moe.antimony.hoshi.features.update.DownloadedUpdatePrompt
import moe.antimony.hoshi.navigation.AppShell
import moe.antimony.hoshi.ui.theme.HoshiReaderTheme

@AndroidEntryPoint
class MainActivity : AppCompatActivity() {
    @Inject internal lateinit var uiDependencies: HoshiUiDependencies

    private var pendingImportUri by mutableStateOf<Uri?>(null)
    private var pendingSasayakiReaderBookId by mutableStateOf<String?>(null)
    private var pendingDictionaryLookupRequest by mutableStateOf<PendingDictionaryLookupRequest?>(null)
    private var dictionaryLookupRequestId = 0L
    private var hardwareKeyEventHandler: ((KeyEvent) -> Boolean)? = null
    private var readerGenericMotionHandler: ((MotionEvent) -> Boolean)? = null
    private val joystickDpad by lazy { ReaderJoystickDpad(Handler(Looper.getMainLooper())) { dispatchKeyEvent(it) } }

    @Inject lateinit var systemThemeObserver: SystemThemeObserver

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestNotificationPermissionIfNeeded()
        if (savedInstanceState == null) {
            pendingImportUri = intent.importUri()
            pendingSasayakiReaderBookId = intent.sasayakiReaderBookIdOrActivePlayback()
            pendingDictionaryLookupRequest = intent.pendingDictionaryLookupRequest()
        } else {
            pendingImportUri = savedInstanceState.getString("pendingImportUri")?.let(Uri::parse)
            pendingSasayakiReaderBookId = savedInstanceState.getString("pendingSasayakiReaderBookId")
            dictionaryLookupRequestId = savedInstanceState.getLong("dictionaryLookupRequestId")
            pendingDictionaryLookupRequest = savedInstanceState.getString("pendingDictionaryLookupQuery")?.let {
                PendingDictionaryLookupRequest(
                    query = it,
                    requestId = dictionaryLookupRequestId,
                    profileId = savedInstanceState.getString("pendingDictionaryLookupProfile"),
                )
            }
        }
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        setContent {
            val settingsViewModel: ReaderSettingsHostViewModel = hiltViewModel()
            val settingsState by settingsViewModel.uiState.collectAsStateWithLifecycle()
            val readerSettings = settingsState.settings
            val systemDark by systemThemeObserver.dark.collectAsStateWithLifecycle()
            val loadedReaderSettings = readerSettings
            LaunchedEffect(loadedReaderSettings?.lockCurrentOrientation) {
                val settings = loadedReaderSettings ?: return@LaunchedEffect
                requestedOrientation = requestedOrientationForLockCurrentOrientation(settings.lockCurrentOrientation)
            }
            val nativeReady = nativeThemeReady(loadedReaderSettings?.displaySettings, systemDark)
            val darkTheme = loadedReaderSettings?.usesDarkInterface(systemDark) ?: systemDark
            val useDarkSystemBarIcons = loadedReaderSettings?.usesDarkSystemBarIcons(systemDark) ?: !systemDark
            CompositionLocalProvider(
                LocalHoshiUiDependencies provides uiDependencies,
                LocalReaderHardwareKeyHandler provides ::handleHardwareKey,
            ) {
                HoshiReaderTheme(
                    systemDarkTheme = systemDark,
                    darkTheme = darkTheme,
                    eInkMode = loadedReaderSettings?.eInkMode ?: false,
                    useDarkSystemBarIcons = useDarkSystemBarIcons,
                    accentSeed = loadedReaderSettings?.displaySettings?.takeIf { it.accentSource == DisplayAccentSource.Custom }?.accentSeed,
                ) {
                    ReaderSettingsHostError(settingsState, settingsViewModel)
                    if (!nativeReady) return@HoshiReaderTheme
                    val loadedReaderSettings = readerSettings ?: return@HoshiReaderTheme
                    AppShell(
                        pendingImportUri = pendingImportUri,
                        onPendingImportConsumed = { pendingImportUri = null },
                        pendingSasayakiReaderBookId = pendingSasayakiReaderBookId,
                        onPendingSasayakiReaderConsumed = { pendingSasayakiReaderBookId = null },
                        pendingDictionaryLookupRequest = pendingDictionaryLookupRequest,
                        onPendingDictionaryLookupConsumed = { pendingDictionaryLookupRequest = null },
                        readerSettings = loadedReaderSettings,
                        readerSettingsLoadState = settingsState.loadState,
                        onRetryReaderSettings = settingsViewModel::retry,
                        onReaderSettingsChange = settingsViewModel::update,
                        onHardwareKeyEventHandlerChange = { handler -> hardwareKeyEventHandler = handler },
                        onReaderGenericMotionHandlerChange = { handler ->
                            readerGenericMotionHandler = handler
                            if (handler == null) joystickDpad.clear()
                        }
                    )
                    DownloadedUpdatePrompt()
                    SyncAttachPrompt()
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("pendingImportUri", pendingImportUri?.toString())
        outState.putString("pendingSasayakiReaderBookId", pendingSasayakiReaderBookId)
        outState.putLong("dictionaryLookupRequestId", dictionaryLookupRequestId)
        outState.putString("pendingDictionaryLookupQuery", pendingDictionaryLookupRequest?.query)
        outState.putString("pendingDictionaryLookupProfile", pendingDictionaryLookupRequest?.profileId)
    }

    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (handleHardwareKey(event)) {
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun handleHardwareKey(event: KeyEvent): Boolean =
        hardwareKeyEventHandler?.invoke(event) == true

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        // Like dispatchKeyEvent, runs before the WebView so reader hover survives a split-screen
        // refocus that stops DOM mousemove. Non-consuming: it only reads the cursor position.
        if (readerGenericMotionHandler?.invoke(event) == true) {
            return true
        }
        // A controller's D-pad is joystick motion; while the reader is open it becomes D-pad keys here.
        if (readerGenericMotionHandler != null && joystickDpad.onGenericMotionEvent(event)) {
            return true
        }
        return super.dispatchGenericMotionEvent(event)
    }

    // The Sasayaki foreground playback notification needs POST_NOTIFICATIONS on API 33+. Playback
    // still runs if denied — only the notification is hidden.
    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.importUri()?.let { pendingImportUri = it }
        intent.sasayakiReaderBookIdOrActivePlayback()?.let { pendingSasayakiReaderBookId = it }
        intent.pendingDictionaryLookupRequest()?.let { pendingDictionaryLookupRequest = it }
    }

    private fun Intent?.importUri(): Uri? =
        this?.data?.takeIf { action == Intent.ACTION_VIEW }

    private fun Intent?.sasayakiReaderBookId(): String? =
        this?.getStringExtra(SasayakiPlaybackReturnBookIdExtra)
            ?.takeIf { action == SasayakiPlaybackReturnAction && it.isNotBlank() }

    private fun Intent?.sasayakiReaderBookIdOrActivePlayback(): String? =
        sasayakiReaderBookId()
            ?: takeIf { it?.action == Intent.ACTION_MAIN }
                ?.let { uiDependencies.sasayakiPlaybackServiceRuntime.activePlaybackBookId() }

    private fun Intent?.pendingDictionaryLookupRequest(): PendingDictionaryLookupRequest? {
        val nextRequestId = dictionaryLookupRequestId + 1L
        return PendingDictionaryLookupRequest.fromIntent(this, nextRequestId)?.also {
            dictionaryLookupRequestId = nextRequestId
        }
    }
}

internal fun requestedOrientationForLockCurrentOrientation(lockCurrentOrientation: Boolean): Int =
    if (lockCurrentOrientation) {
        ActivityInfo.SCREEN_ORIENTATION_LOCKED
    } else {
        ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
