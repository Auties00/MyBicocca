package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog

/**
 * A degree programme offered in an academic year, as the public offer lists it.
 *
 * @property id `cdsId`, which the public exam page asks for.
 * @property code `cdsCod`, e.g. E3101Q.
 * @property typeCode `tipoCorsoCod`: L2, LM, LM5...
 * @property departmentCode `dipCod` of the department the programme belongs to.
 */
data class OfferedProgramme(
    val id: Long,
    val code: String,
    val name: String,
    val typeCode: String?,
    val departmentCode: String?,
)

/**
 * The university's public offer, read with no sign-in: the programmes of a year and the courses
 * each teaches, for a folder of another programme.
 */
interface ProgrammeOfferRepository {
    /** Every programme offered in [academicYear], by name. Throws when the offer cannot be read. */
    suspend fun programmes(academicYear: Int): List<OfferedProgramme>

    /** The programme coded [code] in [academicYear]; null when the offer has none. */
    suspend fun programme(academicYear: Int, code: String): OfferedProgramme?

    /**
     * The courses [programme] teaches in [academicYear], with their editions, by year of course
     * where the timetable tells it. Throws when they cannot be read.
     */
    suspend fun catalog(programme: OfferedProgramme, academicYear: Int): CourseCatalog

    /** [catalog] with which partitions of [activityCodes] have lessons; null when the timetables cannot be read. */
    suspend fun splits(programme: OfferedProgramme, catalog: CourseCatalog, activityCodes: Set<String>): CourseCatalog?
}
