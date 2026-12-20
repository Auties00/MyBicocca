plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.profile"
}

dependencies {
    implementation(libs.androidx.activity.compose)
    implementation(libs.coil.compose)
    implementation(libs.haze)
    implementation(libs.haze.materials)
}
