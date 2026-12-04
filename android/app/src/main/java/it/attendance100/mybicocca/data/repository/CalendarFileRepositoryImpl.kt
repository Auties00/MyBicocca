package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.data.local.file.ContentUriReader
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
import it.attendance100.mybicocca.domain.repository.CalendarFileRepository
import it.attendance100.mybicocca.domain.repository.CalendarFileRepository.Companion.MAX_BYTES
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
open class CalendarFileRepositoryImpl @Inject constructor(
    private val reader: ContentUriReader,
) : CalendarFileRepository {

    override suspend fun read(uri: String): CalendarFile {
        val meta = reader.probe(uri)
        if ((meta.sizeBytes ?: 0) > MAX_BYTES) throw CalendarFileTooLargeException(MAX_BYTES)
        val bytes = reader.readAtMost(uri, MAX_BYTES) ?: throw CalendarFileTooLargeException(MAX_BYTES)
        return CalendarFile(meta.fileName, bytes)
    }
}
