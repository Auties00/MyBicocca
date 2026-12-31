package it.attendance100.mybicocca.data.admin

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.admin.AdminMessage
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Heading
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Image
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.ItemList
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock.Paragraph
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test

class AdminMessageParserTest {

    private val images = "https://lab-api.mybicocca.it/announcement/images/"
    private val sha = "ab".repeat(32)

    private fun parse(html: String?, message: String = "Plain", show: String = "true"): AdminMessage? {
        val rich = html?.let { """, "html": ${JsonPrimitive(it)}""" }.orEmpty()
        return AdminMessageParser.parse(
            """{"id": "7", "show": $show, "title": "Hello", "message": ${JsonPrimitive(message)}$rich}""",
        )
    }

    private fun blocks(html: String) = parse(html)?.blocks

    @Test
    fun `every kind of block is read`() {
        val html = "<p>a <strong>b</strong> <em>c</em> <u>d</u><br>e</p><h3>f</h3>" +
            "<ol><li>g</li><li><a href=\"https://example.org/\">h</a></li></ol><ul><li>i</li></ul>" +
            "<img src=\"$images$sha\" alt=\"A &quot;map&quot;\" width=\"800\" height=\"400\">"

        assertThat(parse(html)).isEqualTo(
            AdminMessage(
                id = "7",
                title = "Hello",
                blocks = listOf(
                    Paragraph("a <strong>b</strong> <em>c</em> <u>d</u><br>e"),
                    Heading("f"),
                    ItemList(listOf("g", "<a href=\"https://example.org/\">h</a>"), numbered = true),
                    ItemList(listOf("i"), numbered = false),
                    Image("$images$sha", "A \"map\"", width = 800, height = 400),
                ),
            ),
        )
    }

    @Test
    fun `announcements from before there was HTML keep their paragraphs and lines`() {
        assertThat(parse(null, message = "1 < 2 & so on\nnext line\n\n \nAnother")?.blocks).containsExactly(
            Paragraph("1 &lt; 2 &amp; so on<br>next line"),
            Paragraph("Another"),
        ).inOrder()
    }

    @Test
    fun `the plain text is shown when nothing in the HTML can be`() {
        assertThat(blocks("<script>x()</script><p> </p>")).containsExactly(Paragraph("Plain"))
    }

    @Test
    fun `what isn't known loses its tags, and never its text`() {
        assertThat(blocks("bare <video src=\"x\">film</video><table><tr><td>cell</td></tr></table>"))
            .containsExactly(Paragraph("bare"), Paragraph("film"), Paragraph("cell")).inOrder()
        assertThat(blocks("<p onclick=\"x()\"><a href=\"javascript:x()\">a</a><script>x()</script></p>"))
            .containsExactly(Paragraph("<a>a</a>"))
    }

    @Test
    fun `only the team's own images are loaded, and only with a size`() {
        listOf(
            "<img src=\"https://evil.example/announcement/images/$sha\" width=\"8\" height=\"4\">",
            "<img src=\"http://lab-api.mybicocca.it/announcement/images/$sha\" width=\"8\" height=\"4\">",
            "<img src=\"$images../../secret\" width=\"8\" height=\"4\">",
            "<img src=\"$images$sha\" width=\"0\" height=\"4\">",
            "<img src=\"$images$sha\" height=\"4\">",
        ).forEach { assertThat(blocks("<p>a</p>$it")).containsExactly(Paragraph("a")) }
    }

    @Test
    fun `nothing is shown unless it is whole and asked for`() {
        assertThat(parse("<p>a</p>", show = "false")).isNull()
        assertThat(parse("<p>a</p>", show = "\"true\"")).isNotNull()
        listOf(
            "",
            "{}",
            "[]",
            "not json",
            """{"show": true, "title": "a", "message": "b"}""",
            """{"show": true, "id": "1", "message": "b"}""",
            """{"show": true, "id": "1", "title": "a"}""",
            """{"show": true, "id": "1", "title": "a", "message": null}""",
            """{"show": true, "id": "1", "title": "a", "message": " "}""",
        ).forEach { assertThat(AdminMessageParser.parse(it)).isNull() }
        assertThat(AdminMessageParser.parse("""{"show": true, "id": 1, "title": "a", "message": "b"}""")?.id)
            .isEqualTo("1")
    }
}
