package it.attendance100.mybicocca.domain.model.mensa

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenGap.LOADING
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenGap.MISSING
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenGap.NOT_LOADED
import org.junit.Test

/** The menu's entry and the dish's own details as one, and what is said when either isn't whole. */
class MensaDishAllergensTest {

    private val gluten = MensaAllergen(1, "Glutine", "Glutine", null)
    private val milk = MensaAllergen(7, "Latte", "Latte", null)
    private val eggs = MensaAllergen(3, "Uova", "Uova", null)
    private val frozen = MensaAllergen(19, "Contiene ingredienti surgelati/congelati", "Contiene", null, MensaAllergenKind.CONTENT)

    private val none = emptyList<MensaAllergen>()

    private fun dish(contains: List<MensaAllergen>? = none, traces: List<MensaAllergen>? = none, id: Int = 1) = MensaDish(
        id = id, name = "Riso", shortName = "Riso", courseId = 1, courseName = "Primi", mealTypeId = 3, mealTypeName = "Pranzo",
        imageUrl = null, thumbUrl = null, majorAllergens = contains, traceAllergens = traces,
        caloricLabel = null, caloricColorHex = null, dietaryBadges = emptyList(),
    )

    private fun detail(
        contains: List<MensaAllergen>? = none,
        traces: List<MensaAllergen>? = none,
        ingredientAllergens: List<Int>? = emptyList(),
    ) = MensaDishDetail(
        id = 1, name = "Riso", description = null, imageUrl = null, netQuantityGrams = null,
        ingredients = listOf(MensaIngredient(1, "Riso", "80 g", ingredientAllergens)),
        majorAllergens = contains, traceAllergens = traces, displayNutrition = false, nutritionSource = null,
        nutritionRows = emptyList(), gdaItems = emptyList(), dietaryBadges = emptyList(),
    )

    private fun loaded(
        contains: List<MensaAllergen>? = none,
        traces: List<MensaAllergen>? = none,
        ingredientAllergens: List<Int>? = emptyList(),
    ) = MensaDishDetailState.Loaded(detail(contains, traces, ingredientAllergens))

    @Test
    fun `both sources count, and contained beats traces whichever says it`() {
        val joined = dish(contains = listOf(gluten), traces = listOf(milk)).allergens(loaded(listOf(milk), listOf(gluten, eggs)))

        assertThat(joined.contains).containsExactly(gluten, milk).inOrder()
        assertThat(joined.traces).containsExactly(eggs)
        assertThat(joined.gap).isNull()
        assertThat(joined.declaresNone).isFalse()
    }

    @Test
    fun `none is only said when both were read whole and name none`() {
        assertThat(dish().allergens(loaded()).declaresNone).isTrue()
        assertThat(dish().allergens(null).declaresNone).isFalse()
        assertThat(dish(traces = listOf(milk)).allergens(loaded()).declaresNone).isFalse()

        val unsaid = mapOf(
            dish() to MensaDishDetailState.Loading() to LOADING,
            dish() to MensaDishDetailState.Loading(detail()) to LOADING,
            dish() to MensaDishDetailState.Failed() to NOT_LOADED,
            dish() to MensaDishDetailState.Failed(detail()) to NOT_LOADED,
            dish() to MensaDishDetailState.Loaded(detail().copy(ingredients = null)) to MISSING,
            dish(contains = null) to loaded() to MISSING,
            dish(traces = null) to loaded() to MISSING,
            dish(contains = null) to MensaDishDetailState.Loading() to MISSING,
            dish() to MensaDishDetailState.Failed(detail(traces = null)) to MISSING,
            dish() to MensaDishDetailState.Failed(detail(ingredientAllergens = null)) to NOT_LOADED,
            dish() to loaded(contains = null) to MISSING,
            dish() to loaded(traces = null) to MISSING,
            dish() to loaded(ingredientAllergens = listOf(1)) to MISSING,
            dish() to loaded(ingredientAllergens = null) to MISSING,
        )
        unsaid.forEach { (sources, gap) ->
            val joined = sources.first.allergens(sources.second)
            assertThat(joined.declaresNone).isFalse()
            assertThat(joined.gap).isEqualTo(gap)
        }
    }

    @Test
    fun `a list that is missing doesn't take away what the others name`() {
        val joined = dish(contains = null, traces = listOf(milk)).allergens(loaded(contains = listOf(gluten), traces = null))

        assertThat(joined.contains).containsExactly(gluten)
        assertThat(joined.traces).containsExactly(milk)
        assertThat(joined.gap).isEqualTo(MISSING)
    }

    @Test
    fun `an old copy goes on warning while a new one is asked for, and when that fails`() {
        assertThat(dish().allergens(MensaDishDetailState.Loading(detail(listOf(eggs)))).contains).containsExactly(eggs)

        val failed = dish().allergens(MensaDishDetailState.Failed(detail(listOf(eggs))))
        assertThat(failed.contains).containsExactly(eggs)
        assertThat(failed.gap).isNull()
        assertThat(failed.declaresNone).isFalse()
        // Here it's true that only the menu names any.
        assertThat(dish(listOf(milk)).allergens(MensaDishDetailState.Failed(detail())).gap).isEqualTo(NOT_LOADED)
    }

    @Test
    fun `the note on frozen ingredients is no allergen, and an ingredient's 19 only means it when a list says so`() {
        val joined = dish(contains = listOf(frozen)).allergens(loaded(ingredientAllergens = listOf(19)))
        assertThat(joined.declaresNone).isTrue()
        assertThat(joined.frozenNotice).isEqualTo(frozen)

        val unexplained = dish().allergens(loaded(ingredientAllergens = listOf(19)))
        assertThat(unexplained.declaresNone).isFalse()
        assertThat(unexplained.gap).isEqualTo(MISSING)
    }

    @Test
    fun `what isn't known is only said to a user who chose allergens`() {
        val joined = dish(contains = null).allergens(MensaDishDetailState.Failed())

        assertThat(joined.matches(MensaAllergenPreferences()).gap).isNull()
        assertThat(joined.matches(MensaAllergenPreferences(allergenIds = setOf(1))).gap).isEqualTo(MISSING)
    }

    @Test
    fun `an order that came without lists goes by the dish's details once they are read`() {
        fun gap(details: MensaDishDetailState?) = dish(contains = null, traces = null).placed(details).allergens(details).gap

        assertThat(gap(null)).isEqualTo(MISSING)
        assertThat(gap(MensaDishDetailState.Failed(detail()))).isEqualTo(MISSING)
        assertThat(gap(loaded())).isNull()
        assertThat(gap(loaded(traces = null))).isEqualTo(MISSING)

        val named = loaded(listOf(eggs))
        assertThat(dish(contains = null, traces = listOf(milk)).placed(named).allergens(named).contains).containsExactly(eggs)
        assertThat(dish(contains = null, traces = listOf(milk)).placed(named).allergens(named).traces).containsExactly(milk)
    }

    @Test
    fun `the filter hides by both sources, but never a dish that is open or in the order`() {
        val hide = MensaAllergenPreferences(allergenIds = setOf(1), hideMatchingDishes = true)
        val dishes = listOf(dish(listOf(gluten), id = 1), dish(id = 2), dish(contains = null, id = 3), dish(traces = listOf(gluten), id = 4), dish(id = 5))
        val details = mapOf(2 to loaded(listOf(gluten)), 5 to loaded(traces = listOf(gluten)))

        assertThat(dishes.hiddenBy(hide)).containsExactly(1)
        assertThat(dishes.hiddenBy(hide, details)).containsExactly(1, 2)
        assertThat(dishes.hiddenBy(hide, details, keep = setOf(2))).containsExactly(1)
        assertThat(dishes.hiddenBy(hide.copy(hideMatchingDishes = false), details)).isEmpty()
    }
}
