plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.calendar"
}

dependencies {
    implementation(project(":feature:courseselection"))
    implementation(project(":feature:qr"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.zxing.core)
}
