plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.library"
}

dependencies {
    implementation(project(":feature:qr"))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.compose.animation.graphics)
    implementation(libs.coil.compose)
}
