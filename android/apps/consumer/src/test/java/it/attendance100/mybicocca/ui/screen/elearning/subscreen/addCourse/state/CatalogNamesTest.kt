package it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.state

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.repository.ElearningCatalogRepositoryImpl
import it.attendance100.mybicocca.domain.model.elearning.catalog.CatalogNode
import it.attendance100.mybicocca.domain.model.elearning.catalog.CatalogSection
import it.attendance100.mybicocca.domain.model.elearning.catalog.ElearningCatalog
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.util.Locale

/** Covers the English display names of the add-course catalog and the search over them. */
class CatalogNamesTest {

    private suspend fun catalog() = ElearningCatalogRepositoryImpl().load()

    private fun allNodes(node: CatalogNode): List<CatalogNode> = listOf(node) + node.children.flatMap(::allNodes)

    @Test
    fun `only an English locale translates`() {
        assertThat(CatalogNames.forLocale(Locale.UK)).isEqualTo(CatalogNames.English)
        assertThat(CatalogNames.forLocale(Locale.ITALY)).isEqualTo(CatalogNames.Original)
        assertThat(CatalogNames.Original.display("Area Giuridica")).isEqualTo("Area Giuridica")
    }

    @Test
    fun `numbered patterns keep their numbers`() {
        val expected = mapOf(
            "3° anno" to "Year 3",
            "2° anno (39° Cycle)" to "Year 2 (39° Cycle)",
            "Dal 2° anno" to "From year 2",
            "A.A. 2025-2026" to "A.Y. 2025-2026",
            "Tutorato per le matricole - A.A. 2024-2025" to "Tutoring for first-year students - A.Y. 2024-2025",
            "Tutorato matricole A.A. 2024-2025" to "Tutoring for first-year students A.Y. 2024-2025",
            "Edizione 2023-2024 (III Ed.)" to "Edition 2023-2024 (III Ed.)",
            "Corso di Laurea Magistrale a Ciclo Unico (6 anni)" to "Single-Cycle Master's Degree (6 years)",
        )
        expected.forEach { (original, english) ->
            assertThat(CatalogNames.English.display(original)).isEqualTo(english)
        }
    }

    @Test
    fun `unknown names stay as they are`() {
        listOf("Informatica [E3101Q - E3102Q]", "Geology", "Progetto Virgilio A.A. 2024-2025").forEach {
            assertThat(CatalogNames.English.display(it)).isEqualTo(it)
        }
    }

    @Test
    fun `every translated name exists in the catalog`() = runTest {
        val names = catalog().sections
            .flatMap { section -> section.nodes.flatMap(::allNodes).map { it.name } + section.name }
            .mapTo(HashSet()) { it.trim().lowercase(Locale.ROOT) }
        assertThat(EnglishNames.keys - names).isEmpty()
    }

    @Test
    fun `every section and area has an English name`() = runTest {
        catalog().sections.forEach { section ->
            (section.nodes.map { it.name } + section.name).filter { it != "Bbetween" }.forEach { name ->
                assertWithMessage(name).that(CatalogNames.English.display(name)).isNotEqualTo(name)
            }
        }
    }

    @Test
    fun `search finds an area by its English or Italian name`() {
        val area = CatalogNode(id = "a", name = "Area Sociologica", url = null, children = emptyList(), courses = emptyList())
        val catalog = ElearningCatalog(sections = listOf(CatalogSection("Didattica online", listOf(area))))
        fun search(query: String) =
            buildSearchRows(catalog, emptyList(), query, CatalogNames.English).single() as SearchRow.Category

        val english = search("sociology")
        assertThat(english.name).isEqualTo("Sociology")
        assertThat(english.isMatch).isTrue()
        assertThat(english.nameHighlights).containsExactly(0..8)
        assertThat(english.areaName).isEqualTo("Area Sociologica")

        val italian = search("sociologica")
        assertThat(italian.isMatch).isTrue()
        assertThat(italian.nameHighlights).isEmpty()
    }
}
