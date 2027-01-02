package it.attendance100.mybicocca.ui.component.permission

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.lifecycle.compose.LifecycleResumeEffect

/**
 * A runtime permission request that knows when Android has stopped asking.
 *
 * After a permission is denied twice, the system dialog never shows again and every request fails
 * at once without a word. From then on the only way is the app's page in system settings. [blocked]
 * says when that is the case, so a button can say "Open settings", and [launch] asks while asking
 * still works and opens that page after.
 */
@Stable
class PermissionRequest internal constructor() {
    var blocked by mutableStateOf(false)
        internal set

    internal var onLaunch: () -> Unit = {}

    fun launch() = onLaunch()
}

/**
 * Remembers a [PermissionRequest] for [permissions]. [onResult] gets whether all of them are held
 * after the system dialog, and also after the user comes back from settings having allowed them.
 */
@Composable
fun rememberPermissionRequest(
    permissions: List<String>,
    onResult: (granted: Boolean) -> Unit = {},
): PermissionRequest {
    val context = LocalContext.current
    val activity = LocalActivity.current
    val latestOnResult by rememberUpdatedState(onResult)
    val prefs = remember(context) { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    var rationaleBefore by remember { mutableStateOf(emptyMap<String, Boolean>()) }
    var launchedAt by remember { mutableStateOf(0L) }
    var awaitingSettings by remember { mutableStateOf(false) }

    fun held(permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    fun rationale(permission: String) =
        activity?.let { ActivityCompat.shouldShowRequestPermissionRationale(it, permission) } == true

    fun isBlocked() = permissions.any { !held(it) && prefs.getBoolean(it, false) && !rationale(it) }

    val request = remember(permissions) { PermissionRequest().also { it.blocked = isBlocked() } }

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val quick = SystemClock.elapsedRealtime() - launchedAt < NO_DIALOG_MILLIS
        prefs.edit {
            permissions.forEach { permission ->
                when {
                    held(permission) -> remove(permission)
                    // Asked before, and now no longer: the second denial.
                    !rationale(permission) && rationaleBefore[permission] == true -> putBoolean(permission, true)
                    // An answer faster than any dialog: the system did not show one.
                    !rationale(permission) && quick -> putBoolean(permission, true)
                }
            }
        }
        request.blocked = isBlocked()
        latestOnResult(permissions.all(::held))
    }

    request.onLaunch = {
        if (isBlocked()) {
            awaitingSettings = true
            openPermissionSettings(context, permissions)
        } else {
            rationaleBefore = permissions.associateWith(::rationale)
            launchedAt = SystemClock.elapsedRealtime()
            launcher.launch(permissions.toTypedArray())
        }
    }

    // Settings may have changed anything while the app was away.
    LifecycleResumeEffect(request) {
        if (permissions.all(::held)) prefs.edit { permissions.forEach(::remove) }
        request.blocked = isBlocked()
        if (awaitingSettings) {
            awaitingSettings = false
            if (permissions.all(::held)) latestOnResult(true)
        }
        onPauseOrDispose { }
    }
    return request
}

/** The app's notification settings for the notification permission, its app page for the rest. */
fun openPermissionSettings(context: Context, permissions: List<String>) {
    val notificationsOnly = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        permissions == listOf(Manifest.permission.POST_NOTIFICATIONS)
    val intent = if (notificationsOnly) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    }
    runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

private const val PREFS = "permission_requests"

/** Below this, a denial came back without the system showing its dialog. */
private const val NO_DIALOG_MILLIS = 350L
