package it.attendance100.mybicocca.domain.model.studyplan

/**
 * A course of the student's study plan with what the EasyStaff study-program catalog adds to
 * it: the semester it is taught in and who teaches it. Feeds the attendance page, which lists
 * the courses up to the current semester.
 *
 * @property name Subject name, preferring the EasyStaff spelling.
 * @property normalizedName Diacritics/spacing-normalized name of the plan activity, the key the
 *   attendance page looks a course up by.
 * @property teacherName Lecturer name as published by EasyStaff.
 * @property semester Semester decoded from the EasyStaff period.
 * @property studyYear Year of the course the activity belongs to.
 * @property cfu CFU weight from the Esse3 plan row; null when the plan omits it.
 */
data class PlannedCourse(
    val name: String,
    val normalizedName: String,
    val teacherName: String,
    val semester: Semester,
    val studyYear: StudyYear,
    val cfu: Int?,
)
