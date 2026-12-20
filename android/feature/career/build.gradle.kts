plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.career"
}

dependencies {
    implementation(project(":data"))
    implementation(project(":feature:profile"))
    implementation(project(":feature:qr"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.compose.animation.graphics)
}
