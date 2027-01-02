package it.attendance100.mybicocca.core.adb

import android.Manifest
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.muntashirakon.adb.android.AdbMdns
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.version.AppBuildInfo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address

/**
 * Pairs with the same phone's Wireless Debugging service and runs
 * `pm grant <this package> android.permission.WRITE_SECURE_SETTINGS`, which the OEM NFC extension
 * needs before it will emulate a tag UID.
 *
 * The user has to keep the system pairing dialog in front, so the six-digit code is entered
 * through an inline-reply notification instead of an in-app dialog.
 */
class AdbGrantService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pairingMdns: AdbMdns? = null

    @Volatile
    private var discoveredHost: String = "127.0.0.1"

    @Volatile
    private var discoveredPort: Int = -1

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                discoveredPort = -1
                startForegroundStatus(
                    title = getString(R.string.coffeecapp_adb_searching_title),
                    text = getString(R.string.coffeecapp_adb_searching_text),
                )
                AdbGrantState.update {
                    it.copy(
                        phase = AdbGrantPhase.SEARCHING,
                        discoveredPort = null,
                        message = getString(R.string.coffeecapp_adb_searching_message),
                    )
                }
                try {
                    startMdnsDiscovery()
                } catch (e: SecurityException) {
                    // Looking for the device's own service takes the permission for the network, which the demo lacks.
                    Log.w(TAG, "Discovery not allowed", e)
                    failAndStop(getString(R.string.coffeecapp_adb_error_with_reason, e.javaClass.simpleName, e.message.orEmpty()))
                }
            }

            ACTION_REPLY -> {
                val fromNotification = RemoteInput.getResultsFromIntent(intent)
                    ?.getCharSequence(KEY_PAIRING_CODE)
                    ?.toString()
                val typedInApp = intent.getStringExtra(EXTRA_PAIRING_CODE)
                val code = (fromNotification ?: typedInApp)
                    ?.filter { it.isDigit() }
                    .orEmpty()

                val port = intent.getIntExtra(EXTRA_PAIRING_PORT, -1)
                    .takeIf { it > 0 }
                    ?: discoveredPort
                if (code.length != 6 || port <= 0) {
                    notifyOngoing(
                        buildReplyNotification(
                            port = port,
                            subtitle = getString(R.string.coffeecapp_adb_invalid_code),
                        ),
                    )
                    // A mistyped code must not end the attempt: discovery and the reply
                    // notification stay up, so the user can simply enter it again.
                    AdbGrantState.update {
                        it.copy(
                            codeRejected = true,
                            message = getString(R.string.coffeecapp_adb_invalid_code),
                        )
                    }
                    return START_NOT_STICKY
                }

                notifyOngoing(
                    buildStatusNotification(
                        title = getString(R.string.coffeecapp_adb_pairing_title, port),
                        text = getString(R.string.coffeecapp_adb_pairing_text),
                    ),
                )
                AdbGrantState.update {
                    it.copy(
                        phase = AdbGrantPhase.PAIRING,
                        codeRejected = false,
                        discoveredPort = port,
                        message = getString(R.string.coffeecapp_adb_pairing_message, port),
                    )
                }
                stopMdnsDiscovery()
                pairAndGrant(discoveredHost, port, code)
            }

            ACTION_STOP -> {
                AdbGrantState.update {
                    it.copy(
                        phase = AdbGrantPhase.IDLE,
                        discoveredPort = null,
                        message = getString(R.string.coffeecapp_adb_cancelled),
                    )
                }
                finishService(removeOngoing = true)
                AdbGrantState.refreshPermission(applicationContext)
            }
        }
        return START_NOT_STICKY
    }

    // Android 15+ shortService limit (about three minutes).
    override fun onTimeout(startId: Int, fgsType: Int) {
        Log.w(TAG, "shortService timeout; stopping cleanly")
        AdbGrantState.update {
            it.copy(
                phase = AdbGrantPhase.ERROR,
                message = getString(R.string.coffeecapp_adb_timeout),
            )
        }
        finishService(removeOngoing = true)
    }

    override fun onDestroy() {
        stopMdnsDiscovery()
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundStatus(title: String, text: String) {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIF_ID, buildStatusNotification(title, text), type)
    }

    private fun startMdnsDiscovery() {
        stopMdnsDiscovery()
        pairingMdns = AdbMdns(this, AdbMdns.SERVICE_TYPE_TLS_PAIRING) { hostAddress, port ->
            if (hostAddress != null && port > 0 && port != discoveredPort) {
                // The ADB daemon is on this device: normalize to IPv4 loopback.
                discoveredHost = if (hostAddress is Inet4Address) {
                    hostAddress.hostAddress ?: "127.0.0.1"
                } else {
                    "127.0.0.1"
                }
                discoveredPort = port
                Log.d(TAG, "Discovered pairing service at $discoveredHost:$port")

                AdbGrantState.update {
                    it.copy(
                        phase = AdbGrantPhase.PORT_FOUND,
                        discoveredPort = port,
                        message = getString(R.string.coffeecapp_adb_port_found_message, port),
                    )
                }
                notifyOngoing(
                    buildReplyNotification(
                        port = port,
                        subtitle = getString(R.string.coffeecapp_adb_port_found_text, port),
                    ),
                )
            }
        }.also { it.start() }
    }

    private fun stopMdnsDiscovery() {
        runCatching { pairingMdns?.stop() }
        pairingMdns = null
    }

    private fun pairAndGrant(host: String, pairingPort: Int, pairingCode: String) {
        scope.launch {
            val manager = LocalAdbManager.getInstance(applicationContext)
            try {
                val paired = manager.pair(host, pairingPort, pairingCode)
                if (!paired) {
                    failAndStop(getString(R.string.coffeecapp_adb_pair_rejected))
                    return@launch
                }

                // Give adbd a moment to advertise its TLS connection service.
                delay(600L)

                val connected = manager.connectTls(applicationContext, 10_000L)
                if (!connected) {
                    failAndStop(getString(R.string.coffeecapp_adb_connect_failed))
                    return@launch
                }

                // An interactive shell avoids a known long-destination issue in libadb 3.1.1.
                val shellOutput = manager.openStream("shell:").use { stream ->
                    val command =
                        "pm grant --user current $packageName android.permission.WRITE_SECURE_SETTINGS\nexit\n"
                    val outputStream = stream.openOutputStream()
                    outputStream.write(command.toByteArray(Charsets.UTF_8))
                    outputStream.flush()
                    stream.openInputStream().readUntilClosed().trim()
                }
                Log.d(TAG, "pm grant output: $shellOutput")

                // Verify the package manager, not just the shell output.
                if (hasSecureSettings()) {
                    succeedAndStop()
                } else {
                    val hint = if (shellOutput.contains("SecurityException", ignoreCase = true)) {
                        getString(R.string.coffeecapp_adb_blocked_by_oem)
                    } else {
                        getString(
                            R.string.coffeecapp_adb_not_granted_with_output,
                            shellOutput.ifEmpty { getString(R.string.coffeecapp_adb_no_output) },
                        )
                    }
                    failAndStop(hint)
                }
            } catch (e: Exception) {
                Log.e(TAG, "ADB pairing/grant failed", e)
                // The grant can land even when the connection then breaks.
                if (hasSecureSettings()) {
                    succeedAndStop()
                } else {
                    failAndStop(
                        getString(
                            R.string.coffeecapp_adb_error_with_reason,
                            e.javaClass.simpleName,
                            e.message ?: getString(R.string.coffeecapp_adb_unknown_error),
                        ),
                    )
                }
            } finally {
                runCatching { manager.disconnect() }
            }
        }
    }

    private fun hasSecureSettings(): Boolean =
        checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    private fun succeedAndStop() {
        AdbGrantState.update {
            it.copy(
                isPermissionGranted = true,
                phase = AdbGrantPhase.GRANTED,
                discoveredPort = null,
                message = getString(R.string.coffeecapp_adb_granted_message),
            )
        }
        postFinalResultNotification(
            title = getString(R.string.coffeecapp_adb_granted_title),
            text = getString(R.string.coffeecapp_adb_granted_text),
        )
        finishService(removeOngoing = true)
    }

    private fun failAndStop(reason: String) {
        AdbGrantState.update {
            it.copy(phase = AdbGrantPhase.ERROR, message = reason)
        }
        postFinalResultNotification(
            title = getString(R.string.coffeecapp_adb_failed_title),
            text = reason,
        )
        finishService(removeOngoing = true)
    }

    private fun finishService(removeOngoing: Boolean) {
        stopMdnsDiscovery()
        if (removeOngoing) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        }
        stopSelf()
    }

    private fun buildStatusNotification(title: String, text: String): Notification {
        val stopIntent = PendingIntent.getService(
            this,
            REQ_STOP,
            Intent(this, AdbGrantService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, getString(R.string.common_cancel), stopIntent)
            .build()
    }

    private fun buildReplyNotification(port: Int, subtitle: String): Notification {
        val remoteInput = RemoteInput.Builder(KEY_PAIRING_CODE)
            .setLabel(getString(R.string.coffeecapp_adb_reply_label))
            .build()

        // RemoteInput needs a mutable PendingIntent; keep it explicit and app-scoped.
        val replyIntent = Intent(this, AdbGrantService::class.java).setAction(ACTION_REPLY)
        val replyPendingIntent = PendingIntent.getService(
            this,
            REQ_REPLY,
            replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )

        val replyAction = NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            getString(R.string.coffeecapp_adb_reply_action),
            replyPendingIntent,
        )
            .addRemoteInput(remoteInput)
            .setAllowGeneratedReplies(false)
            .build()

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.notification)
            .setContentTitle(getString(R.string.coffeecapp_adb_found_title, port))
            .setContentText(subtitle)
            .setStyle(NotificationCompat.BigTextStyle().bigText(subtitle))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(replyAction)
            .build()
    }

    private fun postFinalResultNotification(title: String, text: String) {
        val openAppIntent = PendingIntent.getActivity(
            this,
            REQ_OPEN_APP,
            Intent().apply {
                component = ComponentName(packageName, AppBuildInfo.MAIN_ACTIVITY_CLASS_NAME)
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(openAppIntent)
            .build()

        runCatching { NotificationManagerCompat.from(this).notify(RESULT_NOTIF_ID, notification) }
    }

    private fun notifyOngoing(notification: Notification) {
        // Without POST_NOTIFICATIONS the pairing still runs; the sheet's manual code entry is
        // the fallback, so a missing notification must not crash the service.
        runCatching { NotificationManagerCompat.from(this).notify(NOTIF_ID, notification) }
    }

    companion object {
        private const val TAG = "AdbGrantService"
        private val CHANNEL_ID = NotificationChannelId.COFFEECAPP_PAIRING.id
        private const val NOTIF_ID = 3001
        private const val RESULT_NOTIF_ID = 3002
        private const val REQ_REPLY = 4001
        private const val REQ_STOP = 4002
        private const val REQ_OPEN_APP = 4003
        private const val KEY_PAIRING_CODE = "coffeecapp_pairing_code"
        const val EXTRA_PAIRING_CODE = "coffeecapp_pairing_code_text"

        const val ACTION_START = "it.attendance100.mybicocca.action.ADB_GRANT_START"
        const val ACTION_REPLY = "it.attendance100.mybicocca.action.ADB_GRANT_REPLY"
        const val ACTION_STOP = "it.attendance100.mybicocca.action.ADB_GRANT_STOP"
        private const val EXTRA_PAIRING_PORT = "coffeecapp_pairing_port"

        fun start(context: android.content.Context) {
            val intent = Intent(context, AdbGrantService::class.java).setAction(ACTION_START)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: android.content.Context) {
            // The attempt may already have finished; starting a stopped service from the
            // background would otherwise throw.
            runCatching {
                context.startService(Intent(context, AdbGrantService::class.java).setAction(ACTION_STOP))
            }
        }

        fun submitCode(context: android.content.Context, code: String): Boolean {
            if (code.filter { it.isDigit() }.length != 6) return false
            return runCatching {
                context.startService(
                    Intent(context, AdbGrantService::class.java)
                        .setAction(ACTION_REPLY)
                        .putExtra(EXTRA_PAIRING_CODE, code)
                        .putExtra(EXTRA_PAIRING_PORT, AdbGrantState.state.value.discoveredPort ?: -1),
                )
            }.isSuccess
        }
    }
}

/**
 * Everything the stream sends until it ends. libadb throws instead of reporting the end once the
 * shell has exited, which is how a finished command looks.
 */
fun InputStream.readUntilClosed(): String {
    val output = ByteArrayOutputStream()
    val chunk = ByteArray(1024)
    try {
        while (true) {
            val read = read(chunk)
            if (read < 0) break
            output.write(chunk, 0, read)
        }
    } catch (_: IOException) {
    }
    return output.toString(Charsets.UTF_8.name())
}
