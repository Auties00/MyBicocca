package it.attendance100.mybicocca.domain.model.admin

/** What the team tells everyone, or some of the installs. It is shown until its [id] is dismissed. */
data class AdminMessage(
    val id: String,
    val title: String,
    val blocks: List<AnnouncementBlock>,
)

/**
 * A part of an announcement. Texts are HTML with only `strong`, `em`, `u`, `a` and `br` in it, the
 * same few that `web/packages/lab-server/src/html.ts` writes.
 */
sealed interface AnnouncementBlock {
    data class Paragraph(val html: String) : AnnouncementBlock

    data class Heading(val html: String) : AnnouncementBlock

    data class ItemList(val items: List<String>, val numbered: Boolean) : AnnouncementBlock

    /** [description] says what it shows to who can't see it; [width] and [height] are in pixels. */
    data class Image(
        val url: String,
        val description: String,
        val width: Int,
        val height: Int,
    ) : AnnouncementBlock
}
