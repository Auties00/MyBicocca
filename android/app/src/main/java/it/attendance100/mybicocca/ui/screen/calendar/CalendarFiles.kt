package it.attendance100.mybicocca.ui.screen.calendar

import android.content.Context
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.fileViewer.shareFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Where exported calendar files are written before they are shared; served by the FileProvider. */
private const val EXPORT_DIR = "calendar_exports"

/** Writes [file] to the cache and opens the share sheet on it; false when either fails. */
internal suspend fun shareCalendarFile(context: Context, file: ExportedFile): Boolean {
    val path = withContext(Dispatchers.IO) {
        runCatching {
            val dir = File(context.cacheDir, EXPORT_DIR).apply { mkdirs() }
            File(dir, file.fileName).apply { writeBytes(file.bytes) }.absolutePath
        }.getOrNull()
    } ?: return false
    return shareFile(context, path, file.fileName, file.mimeType)
}
