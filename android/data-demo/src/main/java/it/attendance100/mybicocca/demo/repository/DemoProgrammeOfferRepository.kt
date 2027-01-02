package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.PublishedLessons
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import javax.inject.Inject
import javax.inject.Singleton

/**
 * A small public offer: a handful of programmes, each with a few courses over its years, one of
 * them split into two streams so the split picker shows.
 */
@Singleton
class DemoProgrammeOfferRepository @Inject constructor() : ProgrammeOfferRepository {

    private val programmes = listOf(
        OfferedProgramme(20001, "E3001Q", "Fisica", "L2", "2951"),
        OfferedProgramme(20010, "E3101Q", "Informatica", "L2", "2952"),
        OfferedProgramme(20011, "F1802Q", "Informatica", "LM", "2952"),
        OfferedProgramme(20000, "E4102B", "Statistica e Gestione delle Informazioni", "L2", "2958"),
        OfferedProgramme(20020, "E3501Q", "Matematica", "L2", "2953"),
        OfferedProgramme(20030, "E0201Q", "Biotecnologie", "L2", "2950"),
        OfferedProgramme(20040, "E1801M", "Marketing, Comunicazione Aziendale e Mercati Globali", "L2", "2957"),
    ).sortedBy { it.name }

    override suspend fun programmes(academicYear: Int): List<OfferedProgramme> = programmes

    override suspend fun programme(academicYear: Int, code: String): OfferedProgramme? = programmes.firstOrNull { it.code == code }

    override suspend fun catalog(programme: OfferedProgramme, academicYear: Int): CourseCatalog {
        val names = COURSES[programme.code] ?: COURSES.getValue("E3001Q")
        return CourseCatalog(
            careerId = CareerId(-1L),
            currentAcademicYear = academicYear,
            today = DemoClock.now.toLocalDate(),
            courses = names.mapIndexed { index, (year, name) ->
                val code = "${programme.code}%03d".format(index + 10)
                val partitions = if (index == 1) {
                    listOf(partition(code, "T1", "T1 FRONTALE TURNO 1", 1), partition(code, "T2", "T2 FRONTALE TURNO 2", 2))
                } else {
                    listOf(partition(code, "N0", "Nessun partizionamento", 0))
                }
                SelectableCourse(
                    course = PlanCourse(
                        activityCode = code,
                        name = name,
                        courseYear = year,
                        offerYear = academicYear,
                        programmeCode = programme.code,
                        status = CourseStatus.NotStarted,
                        programmeName = programme.name,
                    ),
                    editions = mapOf(
                        academicYear to CourseEdition(
                            academicYear = academicYear,
                            partitions = partitions,
                            published = PublishedLessons(anyLessons = true, areaIds = partitions.mapNotNull { it.areaId }.toSet()),
                        ),
                    ),
                )
            },
        )
    }

    override suspend fun splits(programme: OfferedProgramme, catalog: CourseCatalog, activityCodes: Set<String>): CourseCatalog = catalog

    private fun partition(code: String, partition: String, description: String, index: Int) = CoursePartition(
        code = partition,
        description = description,
        factorCode = if (partition == "N0") null else "CLA",
        periodCode = "S2",
        activityLogId = 90000L + (code.hashCode() and 0xffff) * 10 + index,
        areaId = 600000L + (code.hashCode() and 0xffff) * 10 + index,
    )

    private companion object {
        val COURSES: Map<String, List<Pair<Int, String>>> = mapOf(
            "E3001Q" to listOf(
                1 to "FISICA I",
                1 to "ANALISI MATEMATICA I",
                1 to "LABORATORIO DI FISICA I",
                2 to "FISICA II",
                2 to "MECCANICA ANALITICA",
                3 to "FISICA DELLO STATO SOLIDO",
            ),
            "E4102B" to listOf(
                1 to "STATISTICA DESCRITTIVA",
                2 to "STATISTICA SOCIALE",
                2 to "INFERENZA STATISTICA",
                2 to "MODELLI LINEARI",
                3 to "MACHINE LEARNING PER LA STATISTICA",
            ),
            "E3501Q" to listOf(
                1 to "ALGEBRA I",
                1 to "GEOMETRIA I",
                2 to "ANALISI MATEMATICA III",
                3 to "PROBABILITÀ",
            ),
        )
    }
}
