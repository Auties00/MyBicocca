package it.attendance100.mybicocca.demo.repository

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.domain.model.admin.AdminMessage
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Heading
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Image
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.ItemList
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Paragraph
import it.attendance100.mybicocca.domain.repository.admin.AdminMessageRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject
import javax.inject.Singleton

/** No announcement, so that a real one never covers a screenshot, until [showSample] is called. */
@Singleton
class DemoAdminMessageRepository @Inject constructor(
    @param:ApplicationContext private val context: Context,
) : AdminMessageRepository {

    private val message = MutableStateFlow<AdminMessage?>(null)

    /** An invented one with everything an announcement can hold, and [long] enough to scroll or not. */
    fun showSample(long: Boolean) {
        message.value = AdminMessage(
            id = "demo",
            title = if (long) "The exam session of January opens later than planned" else "EasyStaff is down",
            blocks = if (long) longText() else listOf(
                Paragraph("The timetable <strong>can't be loaded</strong> this morning. What you saved before still shows."),
            ),
        )
    }

    private fun longText(): List<AnnouncementBlock> = listOf(
        Paragraph("It opens on <strong>12 January</strong> at <em>10:00</em>, for <u>all</u> courses."),
        Image(
            url = "android.resource://${context.packageName}/drawable/elearning_idoling",
            description = "The new dates",
            width = 1280,
            height = 825,
        ),
        Heading("What you can do"),
        ItemList(
            items = listOf("Look at the dates", "Fill in the questionnaires, or you can't book any of the exams"),
            numbered = true,
        ),
        Paragraph("More on <a href=\"https://example.org/\">our page</a>."),
        ItemList(items = listOf("Written exams first", "Oral ones from the second week"), numbered = false),
    ) + List(8) { Paragraph("The timetable is not there. We told them, and look at it again tomorrow.") }

    override fun observeMessage(): Flow<AdminMessage?> = message

    override suspend fun dismissMessage(id: String) {
        message.update { it?.takeIf { shown -> shown.id != id } }
    }

    override suspend fun fetch() = Unit
}
