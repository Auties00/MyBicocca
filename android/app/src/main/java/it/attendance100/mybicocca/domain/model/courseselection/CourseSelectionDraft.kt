package it.attendance100.mybicocca.domain.model.courseselection

/**
 * The selection while the student edits it: which courses are checked and the split chosen for
 * each. A split stays with its course while the course is unchecked, so checking it again brings
 * the choice back; only the checked courses are saved.
 *
 * @property added The courses of other programmes the selection it started from named, so one
 *   the catalog does not list is saved back whole.
 */
data class CourseSelectionDraft(
    val checked: Set<String> = emptySet(),
    val splits: Map<String, SplitChoice> = emptyMap(),
    val added: Map<String, AddedCourse> = emptyMap(),
) {
    fun isChecked(activityCode: String): Boolean = activityCode in checked

    fun splitOf(activityCode: String): SplitChoice = splits[activityCode] ?: SplitChoice.None

    fun toggle(activityCode: String): CourseSelectionDraft =
        copy(checked = if (activityCode in checked) checked - activityCode else checked + activityCode)

    fun check(activityCode: String): CourseSelectionDraft = copy(checked = checked + activityCode)

    fun withSplit(activityCode: String, split: SplitChoice): CourseSelectionDraft =
        copy(splits = if (split.isEmpty) splits - activityCode else splits + (activityCode to split))

    /**
     * The selection to save: the checked courses in the order [catalog] lists them, each with its
     * split cut down to what the edition shown offers. Checked courses the catalog does not list
     * are kept as they are.
     */
    fun toSelection(catalog: CourseCatalog?): CourseSelection {
        val listed = catalog?.years.orEmpty().flatMap { it.courses }
        val known = listed.filter { it.activityCode in checked }.map { course ->
            val options = SplitOptions.of(course.shownEdition(catalog!!.currentAcademicYear))
            SelectedCourse(course.activityCode, options.sanitize(splitOf(course.activityCode)), course.asAdded)
        }
        val listedCodes = listed.mapTo(HashSet()) { it.activityCode }
        val unknown = checked.filter { it !in listedCodes }.sorted().map { SelectedCourse(it, splitOf(it), added[it]) }
        return CourseSelection(known + unknown)
    }

    companion object {
        fun of(selection: CourseSelection): CourseSelectionDraft = CourseSelectionDraft(
            checked = selection.activityCodes,
            splits = selection.courses.filter { !it.split.isEmpty }.associate { it.activityCode to it.split },
            added = selection.courses.mapNotNull { it.added }.associateBy { it.activityCode },
        )

        /** What a student who has not chosen yet starts from: the default checks, with the splits Esse3 names. */
        fun defaultOf(catalog: CourseCatalog): CourseSelectionDraft =
            of(catalog.defaultSelection(withPresetSplits = true))
    }
}
