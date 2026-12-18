plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.settings"
}

dependencies {
    implementation(project(":core:database"))
    implementation(project(":data"))
    implementation(project(":feature:auth"))
    implementation(project(":feature:profile"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.browser)
    implementation(libs.coil.compose)
    implementation(libs.play.services.oss.licenses)
}
