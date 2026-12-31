package it.attendance100.mybicocca.data.admin

import it.attendance100.mybicocca.domain.model.admin.AdminMessage
import it.attendance100.mybicocca.domain.model.admin.AnnouncementBlock
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import org.jsoup.nodes.Entities
import org.jsoup.nodes.Node
import org.jsoup.nodes.TextNode
import org.jsoup.safety.Safelist

/**
 * Reads the announcement that the admin site writes in Remote Config. Someone can also have typed it
 * in Firebase, so everything that isn't one of the known blocks is left out.
 */
object AdminMessageParser {

    /**
     * The announcement, only when it is complete and marked `show`; null for anything else (blank,
     * `{}`, `show: false`, a malformed payload).
     */
    fun parse(payload: String): AdminMessage? = runCatching {
        val stored = Json.parseToJsonElement(payload).jsonObject
        if (!stored.text("show").toBoolean()) return null
        val id = stored.text("id") ?: return null
        val title = stored.text("title") ?: return null
        val blocks = stored.text("html")?.let(::readHtml).orEmpty()
            .ifEmpty { stored.text("message")?.let(::readText).orEmpty() }
        AdminMessage(id, title, blocks).takeIf { blocks.isNotEmpty() }
    }.getOrNull()

    private fun JsonObject.text(key: String): String? = get(key)?.jsonPrimitive?.contentOrNull

    private fun readHtml(html: String): List<AnnouncementBlock> =
        Jsoup.parseBodyFragment(html).outputSettings(COMPACT).body().childNodes().mapNotNull { node ->
            when (node) {
                is TextNode -> inline(node)?.let(AnnouncementBlock::Paragraph)
                is Element -> readBlock(node)
                else -> null
            }
        }

    private fun readBlock(element: Element): AnnouncementBlock? = when (element.normalName()) {
        "h1", "h2", "h3", "h4", "h5", "h6" -> inline(element)?.let(AnnouncementBlock::Heading)
        "ul", "ol" -> element.children().mapNotNull { inline(it) }
            .takeIf { it.isNotEmpty() }
            ?.let { AnnouncementBlock.ItemList(it, numbered = element.normalName() == "ol") }
        "img" -> readImage(element)
        else -> inline(element)?.let(AnnouncementBlock::Paragraph)
    }

    private fun readImage(element: Element): AnnouncementBlock? {
        val url = element.attr("src")
        val width = element.attr("width").toIntOrNull() ?: return null
        val height = element.attr("height").toIntOrNull() ?: return null
        if (!IMAGE_URL.matches(url) || width !in SIDES || height !in SIDES) return null
        return AnnouncementBlock.Image(url, element.attr("alt"), width, height)
    }

    /** The formatting that stays inside a text; null if there is no text. */
    private fun inline(node: Node): String? = Jsoup.clean(node.outerHtml(), "", INLINE, COMPACT).trim()
        .takeIf { Jsoup.parseBodyFragment(it).text().isNotBlank() }

    /** Versions of the admin site from before there was HTML, and whoever types in Firebase, write this. */
    private fun readText(text: String): List<AnnouncementBlock> = text.split(EMPTY_LINE)
        .filter(String::isNotBlank)
        .map { AnnouncementBlock.Paragraph(Entities.escape(it.trim()).replace("\n", "<br>")) }

    private val INLINE = Safelist.none()
        .addTags("strong", "b", "em", "i", "u", "br", "a")
        .addAttributes("a", "href")
        .addProtocols("a", "href", "http", "https", "mailto")
    private val COMPACT = Document.OutputSettings().prettyPrint(false)
    private val EMPTY_LINE = Regex("""\n[^\S\n]*\n""")

    /** Only the team's own, or another site would see who reads the announcement. */
    private val IMAGE_URL =
        Regex("""https://lab-api\.mybicocca\.it/announcement/images/[0-9a-f]{64}""")
    private val SIDES = 1..10_000
}
