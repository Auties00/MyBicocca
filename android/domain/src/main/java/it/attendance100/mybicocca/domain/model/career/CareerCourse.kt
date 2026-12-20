package it.attendance100.mybicocca.domain.model.career

/**
 * One course of a career's approved study plan, kept on the device so the e-learning tab can
 * place Moodle courses without the network.
 *
 * @property courseYear The plan's year of course: the one the e-learning filters show.
 * @property offerYear The academic year the course is offered to the student in, as its start year.
 * @property hosts By academic year, the courses hosting this one when it is shared: their Moodle
 *   spaces hold the material, under their own codes.
 */
data class CareerCourse(
    val careerId: CareerId,
    val activityCode: String,
    val name: String,
    val courseYear: Int,
    val offerYear: Int,
    val hosts: Map<Int, Set<String>> = emptyMap(),
)
