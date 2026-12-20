import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.dependencies

class AndroidFeatureConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) {
        with(target) {
            pluginManager.apply("mybicocca.android.library")
            pluginManager.apply("mybicocca.android.compose")
            pluginManager.apply("mybicocca.android.hilt")

            dependencies {
                add("implementation", project(":core:resources"))
                add("implementation", project(":core:common"))
                add("implementation", project(":core:ui"))
                add("implementation", project(":domain"))
                add("implementation", libs.findLibrary("androidx-core-ktx").get())
                add("implementation", libs.findLibrary("androidx-hilt-navigation-compose").get())
                add("implementation", libs.findLibrary("androidx-lifecycle-runtime-compose").get())
                add("implementation", libs.findLibrary("androidx-lifecycle-viewmodel-compose").get())
                add("implementation", libs.findLibrary("androidx-navigation3-runtime").get())
            }
        }
    }
}
