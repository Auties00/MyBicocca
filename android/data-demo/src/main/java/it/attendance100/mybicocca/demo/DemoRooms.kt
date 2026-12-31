package it.attendance100.mybicocca.demo

import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.map.MapRoom
import it.attendance100.mybicocca.domain.model.map.RoomCode
import it.attendance100.mybicocca.domain.model.map.RoomScheduleEntry
import java.time.DayOfWeek
import java.time.LocalDate

/**
 * The campus's rooms and what goes on in them. Names, seats and floors follow the real buildings, as
 * in the web app's demo; the bookings are invented, and the same whenever a day is looked at.
 */
object DemoRooms {
    private data class Booking(val title: String, val kind: String, val teacher: String?)

    private val bookings = listOf(
        Booking("Fisica I", "Lezione", "Marta Riva"),
        Booking("Chimica Generale", "Lezione", "Pietro Longhi"),
        Booking("Istituzioni di Diritto Pubblico", "Lezione", "Chiara Donati"),
        Booking("Psicologia dello Sviluppo", "Lezione", "Irene Costa"),
        Booking("Economia Politica", "Lezione", "Andrea Villa"),
        Booking("Statistical Modelling", "Lezione", "Silvia Monti"),
        Booking("Tutoraggio Fisica II", "Tutorato", "Luca Serra"),
        Booking("Appello di Analisi Matematica I", "Esame", "Giulia Ferraro"),
        Booking("Seminario di dipartimento", "Seminario", null),
    )

    /** The hours a booking starts at, half past each, two hours long. */
    private val starts = listOf(8, 10, 12, 14, 16)

    private val rooms: Map<BuildingCode, List<MapRoom>> = mapOf(
        "U01" to listOf(
            room("U1-01", "U1- 01 con Podio", 163, -1),
            room("U1-02", "U1-02 con Podio", 97, -1),
            room("U1-03", "U1-03 con Podio", 130, -1),
            room("U1-04", "U1-04 con Podio", 97, -1),
            room("U1-05", "U1-05 con Podio", 97, -1),
            room("U1-06", "U1-06 con Podio", 116, -1),
            room("U1-08", "U1-08 con Podio", 147, -1),
            room("U1-09", "U1-09 con Podio", 174, -1),
            room("U1-10", "U1-10 con podio", 107, 0),
            room("U1-11", "U1-11", 46, 0),
            room("U1-12", "U1-12", 46, 0),
            room("U1-13", "U1-13", 46, 0),
        ),
        "U02" to listOf(
            room("U2-01", "U2-01 con Podio", 168, -1),
            room("U2-02", "U2-02 con Podio", 115, -1),
            room("U2-03", "U2-03", 46, 0),
            room("U2-04", "U2-04", 46, 0),
            room("U2-05", "U2-05", 46, 0),
            room("U2-06", "U2-06 con Podio", 160, -1),
            room("U2-07", "U2-07 con Podio", 174, -1),
            room("U2-08a", "U2-08a con Podio", 126, 1),
            room("U2-08b", "U2-08b", 180, 1),
        ),
        "U03" to listOf(
            room("U3-01", "U3-01 con Podio", 185, -1),
            room("U3-02", "U3-02 con Podio", 250, -1),
            room("U3-03", "U3-03 con Podio", 250, -1),
            room("U3-04", "U3-04 con Podio", 166, 0),
            room("U3-05", "U3-05 con Podio", 194, 0),
            room("U3-06", "U3-06", 50, 0),
            room("U3-07", "U3-07 con Podio", 118, 1),
            room("U3-08", "U3-08 con Podio", 110, 1),
        ),
        "U04" to listOf(
            room("U4-01", "U4-01 con Podio", 160, -1),
            room("U4-02", "U4-02 con Podio", 174, -1),
            room("U4-03", "U4-03 con Podio", 174, -1),
            room("U4-04", "U4-04 con Podio", 115, 0),
            room("U4-05", "U4-05", 46, 0),
            room("U4-06", "U4-06", 46, 0),
            room("U4-07", "U4-07", 46, 0),
            room("U4-08", "U4-08 con Podio", 120, 1),
            room("Aula3019_videoconf", "Sala videoconferenza 3019 U4 3°piano", 18, 3),
        ),
        "U05-MATERIALI" to listOf(
            room("U5-2107", "U5-2107", 20, 2),
            room("U5-2109", "U5-2109", 30, 2),
        ),
        "U06" to listOf(
            room("U6-01a", "U6-01a con Podio", 178, 0),
            room("U6-01b", "U6-01b con Podio", 178, 0),
            room("U6-01c", "U6-01c con Podio", 78, 0),
            room("U6-02", "U6-02 con Podio", 247, 0),
            room("U6-03", "U6-03 con Podio", 208, 0),
            room("U6-05", "U6-05 con Podio", 244, 1),
            room("U6-06", "U6-06 con Podio", 286, 1),
            room("U6-07", "U6-07 con Podio", 240, 1),
            room("U6-08", "U6-08 con Podio", 286, 1),
            room("U6-10", "U6-10 con Podio", 100, 2),
            room("U6-11", "U6-11 con Podio", 100, 2),
            room("U6-12", "U6-12", 43, 2),
            room("U6-16", "U6-16", 43, 2),
            room("U6-20", "U6-20 con Podio", 100, 3),
            room("U6-21", "U6-21 con Podio", 100, 3),
            room("U6-31", "U6-31", 34, 3),
        ),
        "U06-GIURISPRUDENZA" to listOf(
            room("GIURI-2117", "Aula  2117", 30, 2),
            room("GIURI-2088", "Aula 2088 (Aula Tribunale)", 30, 2),
            room("GIURI-2151", "Aula 2151 (Sala Lauree)", 80, 2),
        ),
        "U07" to listOf(
            room("U7-01", "U7-01 con Podio", 454, 0),
            room("U7-02", "U7-02 con Podio", 448, 0),
            room("U7-03", "U7-03 con Podio", 477, 0),
            room("U7-04", "U7-04 con Podio", 240, 1),
            room("U7-05", "U7-05 con Podio", 240, 1),
            room("U7-06", "U7-06", 42, 1),
            room("U7-07", "U7-07", 37, 1),
            room("U7-12", "U7-12", 97, 2),
            room("U7-13", "U7-13", 93, 2),
            room("LAB 713", "Laboratorio 713", 60, 7),
        ),
        "U08" to listOf(
            room("U8-01", "U8-01 con Podio", 68, 0),
            room("U8-03", "U8-03 con Podio", 120, 0),
            room("U8-04", "U8-04 con Podio", 120, 0),
            room("U8-AULAMAGNA", "U8-AULAMAGNA", 200, 0),
            room("U8-MICROSCOPI", "Aula Microscopi", 50, 1),
            room("U8-LAB-BIO", "Laboratorio di Biologia", 20, 1),
        ),
        "U09" to listOf(
            room("U9-01", "U9-01 con Podio", 302, 0),
            room("U9-02", "U9-02", 83, 0),
            room("U9-03", "U9-03", 65, 0),
            room("U9-04", "U9-04 con Podio", 119, 1),
            room("U9-05", "U9-05 con Podio", 106, 1),
            room("U9-06", "U9-06 con Podio", 270, 1),
            room("U9-12", "U9-12 con Podio", 61, 2),
            room("U9-13", "U9-13", 52, 2),
        ),
        "U14" to listOf(
            room("U14-T014", "Aula T014", 20, 0),
            room("U14-T023", "Aula T023", 70, 0),
            room("U14-T024", "Aula T024", 70, 0),
        ),
        "U14-DISCO" to listOf(
            room("1036", "Sala Seminari", 49, 1),
            room("1016", "Sala Lettura (1016)", 8, 1),
            room("3003", "Sala Riunioni Terzo Piano (3003)", 8, 3),
        ),
        "U16" to listOf(
            room("U16-01a", "U16-01a con Podio", 142, 0),
            room("U16-01b", "U16-01b con Podio", 147, 0),
            room("U16-07", "U16-07 con Podio", 112, 1),
            room("U16-08", "U16-08 con Podio", 96, 1),
            room("U16-14", "U16-14", 40, 2),
        ),
        "U16-FORMAZIONE" to listOf(
            room("FORMAZIONE - U16-03", "U16-03", 35, 1),
            room("FORMAZIONE - U16-09", "U16-09", 43, 2),
        ),
        "U18" to listOf(
            room("U18-Auditorium", "U18 - Auditorium", 158, 0),
            room("U18-02", "U18-02 con Podio", 134, 0),
            room("U18-05", "U18-05 con Podio", 92, 1),
            room("U18-09-lettini1", "U18-09 (Lettini1)", 30, 1),
        ),
        "U24" to listOf(
            room("U24-C1", "Aula C1", 141, 0),
            room("U24-C2", "Aula C2", 141, 0),
        ),
        "U26" to listOf(
            room("U26-PALESTRA", "PALESTRA BICOCCA", 50, 0),
        ),
        "U28" to listOf(
            room("U28-01", "U28-01", 150, 0),
        ),
        "U38" to listOf(
            room("U38-01", "U38-01 con Podio", 92, 0),
            room("U38-02", "U38-02", 44, 0),
            room("U38-03", "U38-03", 44, 1),
            room("U38-04", "U38-04", 25, 1),
        ),
        "U-BG" to listOf(
            room("U-BERGAMO-0.AU.10", "A-05", 101, 0),
            room("U-BERGAMO-0.AU.11", "A-06", 131, 0),
            room("U-BERGAMO-0.AU.24", "A-07", 31, 0),
            room("U-BERGAMO-1.AU.07", "A-14", 20, 1),
            room("U-BERGAMO-1.AU.08", "A-15", 39, 1),
        ),
        "U-MB" to listOf(
            room("U-CARATE BRIANZA-01-A", "Aula A", 30, 0),
            room("U-CARATE BRIANZA-02-B", "Aula B", 30, 0),
        ),
        "LIB" to listOf(
            room("LIB-U7-713", "LAB 713 (U7)", 60, null),
            room("LIB-U14-T014", "LAB T014 (U14)", 20, null),
        ),
    ).entries.associate { (code, rooms) -> BuildingCode(code).let { building -> building to rooms.map { it.copy(buildingCode = building) } } }

    val all: List<MapRoom> = rooms.values.flatten()

    fun of(building: BuildingCode): List<MapRoom> = rooms[building].orEmpty()

    /** About half of the hours of a working day are booked, others in each room. */
    fun schedule(building: BuildingCode, date: LocalDate): List<RoomScheduleEntry> {
        if (date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY) return emptyList()
        return of(building).flatMap { room ->
            starts.mapNotNull { hour ->
                val roll = "${room.code.value}:$date:$hour".hashCode().mod(PRIME)
                val booking = bookings[roll % bookings.size].takeIf { roll % 100 < 55 } ?: return@mapNotNull null
                RoomScheduleEntry(
                    roomCode = room.code,
                    title = booking.title,
                    kind = booking.kind,
                    teacher = booking.teacher,
                    start = date.atTime(hour, 30),
                    end = date.atTime(hour + 2, 30),
                )
            }
        }
    }

    private const val PRIME = 9_973

    private fun room(code: String, name: String, seats: Int, floor: Int?) =
        MapRoom(code = RoomCode(code), buildingCode = BuildingCode(""), name = name, capacity = seats, floor = floor)
}
