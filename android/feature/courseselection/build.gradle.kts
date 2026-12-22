plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.mybicocca.android.compose)
}

android {
    namespace = "it.attendance100.mybicocca.feature.courseselection"
}

dependencies {
    implementation(project(":core:resources"))
    implementation(project(":core:common"))
    implementation(project(":core:ui"))
    implementation(project(":domain"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
}
