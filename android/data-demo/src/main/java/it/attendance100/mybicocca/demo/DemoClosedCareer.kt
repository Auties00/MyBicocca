package it.attendance100.mybicocca.demo

import java.time.LocalDate

/**
 * The Esse3 side of the demo student's closed career, a Matematica degree given up after the
 * first year: a few exams passed in 2024, the rest of the plan never taken. Its pages show the
 * history only; nothing in it can be acted on.
 */
object DemoClosedCareer {

    const val COURSE_OF_STUDY_ID = 10002L
    const val TOTAL_CREDITS = 180f

    val activities: List<DemoActivity> = listOf(
        DemoActivity(21001, "E3501Q101", "ANALISI MATEMATICA I", 1, 12f, 26, passedOn = LocalDate.of(2024, 2, 6)),
        DemoActivity(21002, "E3501Q102", "GEOMETRIA I", 1, 12f, 24, passedOn = LocalDate.of(2024, 2, 20)),
        DemoActivity(21003, "E3501Q103", "ALGEBRA I", 1, 8f, 27, passedOn = LocalDate.of(2024, 6, 25)),
        DemoActivity(21004, "E3501Q104", "FISICA I", 1, 8f),
        DemoActivity(21005, "E3501Q105", "INFORMATICA", 1, 8f, 30, passedOn = LocalDate.of(2024, 7, 9)),
        DemoActivity(21006, "E3501Q106", "LINGUA INGLESE", 1, 3f),
        DemoActivity(21007, "E3501Q201", "ANALISI MATEMATICA II", 2, 12f),
        DemoActivity(21008, "E3501Q202", "GEOMETRIA II", 2, 12f),
        DemoActivity(21009, "E3501Q203", "PROBABILITÀ", 2, 8f),
    )
}
