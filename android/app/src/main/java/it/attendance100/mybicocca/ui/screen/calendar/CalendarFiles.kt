package it.attendance100.mybicocca.ui.screen.calendar

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.result.contract.ActivityResultContract
import androidx.core.content.FileProvider
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.shareFile
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.withoutThisApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Where exported calendar files are written before they are shared; served by the FileProvider. */
private const val EXPORT_DIR = "calendar_exports"

/** The types the import's file picker offers: calendars, MyBicocca files, and files a provider cannot tell apart. */
internal val CALENDAR_IMPORT_TYPES = arrayOf(
    "text/calendar",
    "text/x-vcalendar",
    "application/ics",
    "application/json",
    "application/octet-stream",
    "text/plain",
)

/** Writes [file] to the cache and opens the share sheet on it; false when either fails. */
internal suspend fun shareCalendarFile(context: Context, file: ExportedFile): Boolean {
    val path = withContext(Dispatchers.IO) { runCatching { cached(context, file).absolutePath }.getOrNull() } ?: return false
    return shareFile(context, path, file.fileName, file.mimeType)
}

/** Opens the share sheet on [files], one or several; false when they cannot be written or shared. */
internal suspend fun shareCalendarFiles(context: Context, files: List<ExportedFile>): Boolean {
    if (files.size <= 1) return files.singleOrNull()?.let { shareCalendarFile(context, it) } ?: false
    val uris = withContext(Dispatchers.IO) {
        runCatching {
            files.map { FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", cached(context, it)) }
        }.getOrNull()
    } ?: return false
    val type = files.map { it.mimeType }.distinct().singleOrNull() ?: "*/*"
    val send = Intent(Intent.ACTION_SEND_MULTIPLE)
        .setType(type)
        .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // The grant travels with the clip, so every file opens in the app picked.
    send.clipData = ClipData.newRawUri(null, uris.first()).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
    return runCatching { context.startActivity(Intent.createChooser(send, null).withoutThisApp(context)) }.isSuccess
}

/** Writes [file] into the document at [uri] the student created; false when it cannot be written. */
internal suspend fun saveCalendarFile(context: Context, uri: Uri, file: ExportedFile): Boolean = withContext(Dispatchers.IO) {
    runCatching {
        checkNotNull(context.contentResolver.openOutputStream(uri, "wt")).use { it.write(file.bytes) }
    }.isSuccess
}

/** Asks where to save an exported file, offering its name and type. */
internal class CreateCalendarDocument : ActivityResultContract<ExportedFile, Uri?>() {
    override fun createIntent(context: Context, input: ExportedFile): Intent =
        Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(input.mimeType)
            .putExtra(Intent.EXTRA_TITLE, input.fileName)

    override fun parseResult(resultCode: Int, intent: Intent?): Uri? = intent?.data?.takeIf { resultCode == Activity.RESULT_OK }
}

private fun cached(context: Context, file: ExportedFile): File {
    val dir = File(context.cacheDir, EXPORT_DIR).apply { mkdirs() }
    return File(dir, file.fileName).apply { writeBytes(file.bytes) }
}
