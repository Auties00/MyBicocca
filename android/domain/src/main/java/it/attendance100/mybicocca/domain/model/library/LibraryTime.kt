package it.attendance100.mybicocca.domain.model.library

import it.attendance100.mybicocca.core.time.AppClock
import java.time.LocalDateTime
import java.time.ZoneId

/** The Bicocca libraries publish times local to Europe/Rome; all wire date-time strings are in it. */
val LibraryZoneId: ZoneId = ZoneId.of("Europe/Rome")

/** The moment on the libraries' own wall clock, wherever the device is. */
fun libraryNow(): LocalDateTime = LocalDateTime.now(AppClock.clock.withZone(LibraryZoneId))
