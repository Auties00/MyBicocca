package it.attendance100.mybicocca.data.repository

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.mockk
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.data.remote.compass.dto.CompassDishDetail
import it.attendance100.mybicocca.data.remote.compass.dto.CompassMenuDishesData
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetail
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Test

/** An allergen list that is missing or damaged never reads as an empty one, and spoils nothing around it. */
class MensaRepositoryAllergensTest {

    // As the canteen's client reads.
    private val json = Json {
        coerceInputValues = true
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val api: CompassApi = mockk(relaxed = true)
    private val repository = MensaRepositoryImpl(api, mockk(relaxed = true), CoroutineScope(Dispatchers.Unconfined), resetClientFactory = { mockk() })

    /** What stands for "a list", from absent to unreadable. */
    private val notLists = listOf(
        "",
        """"%s": null,""",
        """"%s": "Uova",""",
        """"%s": {"ID": 3, "Name": "Uova"},""",
        """"%s": [{"ID": 3, "Name": "Uova"}, {"Name": "Latte"}],""",
        """"%s": [{"ID": 3, "Name": "Uova"}, null],""",
    )

    private suspend fun detail(lists: String, ingredient: String = """"allergensIds": [],"""): MensaDishDetail {
        val text = """{$lists "Name": "Lasagne", "Ingredients": [{$ingredient "ID": 1, "Name": "Pasta"}]}"""
        coEvery { api.menu.getDishDetails(1) } returns json.decodeFromString(CompassDishDetail.serializer(), text)
        return repository.getDishDetail(1)
    }

    private suspend fun menu(lists: String): List<MensaDish> {
        val dishes = """[{$lists "ID": 1, "Name": "Lasagne"}, {"MajorAllergens": [], "TraceAllergens": [], "ID": 2, "Name": "Riso"}]"""
        val course = """{"ID": 1, "Name": "Primi", "Dishes": $dishes}"""
        val day = """{"ID": 1, "MenuId": 400, "Date": "2026-11-18", "Name": "Menu", "MealTypes": [{"ID": 3, "Name": "Pranzo", "DishTypes": [$course]}]}"""
        coEvery { api.menu.getMenuDishes(400) } returns
            json.decodeFromString(CompassMenuDishesData.serializer(), """{"Dates": {"2026-11-18": $day}}""")
        return repository.getMenuSchedule(400).values.single().mealTypes.single().courses.single().dishes
    }

    @Test
    fun `a dish's details`() = runTest {
        notLists.forEach { damaged ->
            val dish = detail(damaged.format("MajorAllergens") + """"TraceAllergens": [],""")
            assertThat(dish.majorAllergens).isNull()
            assertThat(dish.traceAllergens).isEmpty()
            assertThat(dish.ingredients!!.single().name).isEqualTo("Pasta")
            assertThat(detail(""""MajorAllergens": [],""" + damaged.format("TraceAllergens")).traceAllergens).isNull()
        }
        assertThat(detail(""""MajorAllergens": [{"ID": 3, "Name": "Uova"}],""").majorAllergens!!.single().id).isEqualTo(3)
    }

    @Test
    fun `an ingredient`() = runTest {
        suspend fun ids(field: String) = detail("", field).ingredients!!.single().allergenIds

        assertThat(ids("")).isNull()
        listOf("null", "3", "{\"3\": 3}", "[\"uova\"]", "[3, null]").forEach { assertThat(ids(""""allergensIds": $it,""")).isNull() }
        assertThat(ids(""""allergensIds": [],""")).isEmpty()
        assertThat(ids(""""allergensIds": [3],""")).containsExactly(3)
    }

    @Test
    fun `the list of ingredients`() = runTest {
        listOf("", """"Ingredients": null,""", """"Ingredients": "Pasta",""", """"Ingredients": [{"ID": 1}],""").forEach { damaged ->
            val text = """{$damaged "MajorAllergens": [{"ID": 3, "Name": "Uova"}], "TraceAllergens": [], "Name": "Lasagne"}"""
            coEvery { api.menu.getDishDetails(1) } returns json.decodeFromString(CompassDishDetail.serializer(), text)
            val dish = repository.getDishDetail(1)
            assertThat(dish.ingredients).isNull()
            assertThat(dish.majorAllergens).hasSize(1)
        }
    }

    @Test
    fun `a dish on the menu, without losing the rest of the menu`() = runTest {
        notLists.forEach { damaged ->
            val (dish, next) = menu(damaged.format("MajorAllergens") + damaged.format("TraceAllergens"))
            assertThat(dish.name).isEqualTo("Lasagne")
            assertThat(dish.majorAllergens).isNull()
            assertThat(dish.traceAllergens).isNull()
            assertThat(next.majorAllergens).isEmpty()
        }
    }
}
