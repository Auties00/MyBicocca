package it.attendance100.mybicocca.domain.model.career

import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel

/**
 * The degree level a career's short name ends with, from Esse3's course type (`tipoCorsoCod`):
 * L2 and L1 are bachelor's ("L"), LM a master's ("LM"), LM5, LM6 and LMCU single-cycle master's
 * ("LMCU"). A career cached before the code was kept falls back to its [CourseLevel]. Null for any
 * other code, which then gets no suffix.
 */
fun Career.levelSuffix(): String? = when (courseTypeCode?.trim()?.uppercase()) {
    "L1", "L2" -> "L"
    "LM" -> "LM"
    "LM5", "LM6", "LMCU" -> "LMCU"
    null, "" -> when (level) {
        CourseLevel.Bachelor -> "L"
        CourseLevel.Master -> "LM"
        CourseLevel.Doctorate, null -> null
    }
    else -> null
}

/** The programme name in title case followed by the level: "Informatica L", "Medicina LMCU". */
fun Career.shortName(): String {
    val name = SnapshotText.name(description).ifBlank { description.trim() }
    return listOfNotNull(name.takeIf { it.isNotEmpty() }, levelSuffix()).joinToString(" ")
}

/**
 * The careers in the order every career control lists them: open careers first, then closed ones,
 * each newest enrolment first.
 */
fun List<Career>.inDisplayOrder(): List<Career> =
    sortedWith(compareBy<Career> { !it.status.isOpen }.thenByDescending { it.academicYear }.thenByDescending { it.id.value })

/**
 * The short name of each career, with the enrolment year added to those that would read the same
 * as another: "Informatica L 2023".
 */
fun List<Career>.shortNames(): Map<CareerId, String> {
    val names = associate { it.id to it.shortName() }
    val repeated = names.values.groupingBy { it }.eachCount().filterValues { it > 1 }.keys
    return names.mapValues { (id, name) ->
        if (name !in repeated) name
        else first { it.id == id }.academicYear.takeIf { it > 0 }?.let { "$name $it" } ?: name
    }
}
