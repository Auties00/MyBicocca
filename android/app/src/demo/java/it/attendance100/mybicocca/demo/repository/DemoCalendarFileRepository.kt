package it.attendance100.mybicocca.demo.repository

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.data.local.file.ContentUriReader
import it.attendance100.mybicocca.data.repository.CalendarFileRepositoryImpl
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Reads picked files as a real build does, and also the sample calendar shipped in the demo's
 * assets, so a screenshot can open an import with no file picker.
 */
@Singleton
class DemoCalendarFileRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    reader: ContentUriReader,
) : CalendarFileRepositoryImpl(reader) {

    override suspend fun read(uri: String): CalendarFile {
        val asset = uri.removePrefix(ASSET_PREFIX).takeIf { it != uri } ?: return super.read(uri)
        return withContext(Dispatchers.IO) {
            CalendarFile(asset.substringAfterLast('/'), context.assets.open(asset).use { it.readBytes() })
        }
    }

    companion object {
        const val ASSET_PREFIX = "file:///android_asset/"
    }
}
