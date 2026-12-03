package it.attendance100.mybicocca.domain.model.courseselection

import java.time.LocalDate
import java.time.YearMonth

/**
 * The academic year a day falls in, as its first calendar year: the year rolls over in September,
 * so January 2027 belongs to 2026.
 */
fun academicYearOf(date: LocalDate): Int = if (date.monthValue >= 9) date.year else date.year - 1

/** The academic year a month falls in, as its first calendar year. */
fun academicYearOf(month: YearMonth): Int = if (month.monthValue >= 9) month.year else month.year - 1

/** An academic year as students read it: 2024 is "2024/25". */
fun academicYearLabel(startYear: Int): String = "%d/%02d".format(startYear, (startYear + 1) % 100)

/** An academic year as Moodle writes it at the start of a course's short name: 2024 is "2425". */
fun moodleYearTag(startYear: Int): String = "%02d%02d".format(startYear % 100, (startYear + 1) % 100)
