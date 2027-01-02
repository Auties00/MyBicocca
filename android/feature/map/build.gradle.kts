plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.map"
}

dependencies {
    implementation(libs.androidx.activity.compose)
    implementation(libs.maplibre.sdk)
    implementation(libs.maplibre.annotation)
}
