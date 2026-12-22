plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.search"
}

dependencies {
    implementation(libs.androidx.compose.animation.graphics)
}
