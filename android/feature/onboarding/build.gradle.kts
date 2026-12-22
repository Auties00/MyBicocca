plugins {
    alias(libs.plugins.mybicocca.android.feature)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "it.attendance100.mybicocca.feature.onboarding"
}

dependencies {
    implementation(project(":data"))
    implementation(project(":feature:auth"))
    implementation(project(":feature:calendar"))
    implementation(project(":feature:career"))
    implementation(project(":feature:courseselection"))
    implementation(project(":feature:elearning"))
    implementation(project(":feature:library"))
    implementation(project(":feature:mensa"))
    implementation(project(":feature:profile"))
    implementation(project(":feature:qr"))
    implementation(project(":feature:settings"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.biometric)
    implementation(libs.androidx.browser)
    implementation(libs.filament.android)
    implementation(libs.filament.gltfio)
    implementation(libs.kotlinx.serialization.json)
}
