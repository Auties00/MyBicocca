package it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import it.attendance100.mybicocca.core.version.AppBuildInfo
import java.io.File
import java.util.Locale

/**
 * Shares a downloaded file through the Android share sheet. The chooser is launched from the
 * Activity context without FLAG_ACTIVITY_NEW_TASK: a new task would play a task-transition
 * animation that shifts the viewer chrome.
 */
fun shareFile(context: Context, localPath: String, fileName: String, mimeType: String?): Boolean {
    val file = File(localPath)
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    val resolvedMime = mimeType
        ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase(Locale.ROOT))
        ?: "*/*"
    val send = Intent(Intent.ACTION_SEND)
        .setType(resolvedMime)
        .putExtra(Intent.EXTRA_STREAM, uri)
        .putExtra(Intent.EXTRA_TITLE, fileName)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    val chooser = Intent.createChooser(send, fileName).withoutThisApp(context)
    return runCatching { context.startActivity(chooser) }.isSuccess
}

/**
 * [this] chooser without MyBicocca among its targets: the app opens calendar files itself, and
 * would otherwise be offered the very files it hands out.
 */
fun Intent.withoutThisApp(context: Context): Intent =
    putExtra(
        Intent.EXTRA_EXCLUDE_COMPONENTS,
        arrayOf(ComponentName(context.packageName, AppBuildInfo.MAIN_ACTIVITY_CLASS_NAME)),
    )
