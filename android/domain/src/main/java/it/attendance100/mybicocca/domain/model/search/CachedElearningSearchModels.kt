package it.attendance100.mybicocca.domain.model.search

import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseModule
import it.attendance100.mybicocca.domain.model.elearning.course.CourseStaffMember
import it.attendance100.mybicocca.domain.model.elearning.course.SyllabusInfo
import it.attendance100.mybicocca.domain.model.elearning.forum.Discussion
import it.attendance100.mybicocca.domain.model.elearning.forum.ForumId

/** Account-wide cached course module projection used by offline global search. */
data class CachedCourseModuleEntry(
    val courseId: CourseId,
    val sectionId: Int,
    val sectionName: String?,
    val module: CourseModule,
)

/** Account-wide cached syllabus staff projection used by offline global search. */
data class CachedCourseStaffEntry(
    val courseId: CourseId,
    val staff: CourseStaffMember,
)

/** Account-wide cached course sheet projection used by offline global search. */
data class CachedCourseSyllabusEntry(
    val courseId: CourseId,
    val info: SyllabusInfo,
)

/** A prose part of a course sheet that search can land on. */
enum class SyllabusPart {
    Objectives,
    Summary,
    Programme,
    Prerequisites,
    TeachingMethod,
    ReferenceMaterial,
    Assessment,
    OfficeHours,
    Goals,
}

/** The plain text of [part], or null when the sheet does not state it. */
fun SyllabusInfo.textOf(part: SyllabusPart): String? = when (part) {
    SyllabusPart.Objectives -> objectives
    SyllabusPart.Summary -> summary
    SyllabusPart.Programme -> extendedProgramme
        .takeIf { it.isNotEmpty() }
        ?.joinToString("\n") { section -> (listOf(section.title) + section.items).joinToString(" · ") }
    SyllabusPart.Prerequisites -> prerequisites
    SyllabusPart.TeachingMethod -> teachingMethod
    SyllabusPart.ReferenceMaterial -> referenceMaterial
    SyllabusPart.Assessment -> assessment
    SyllabusPart.OfficeHours -> officeHours
    SyllabusPart.Goals -> sustainableDevelopmentGoals
}

/** Account-wide cached forum discussion projection used by offline global search. */
data class CachedForumDiscussionEntry(
    val courseId: CourseId,
    val forumId: ForumId,
    val forumName: String,
    val discussion: Discussion,
)
