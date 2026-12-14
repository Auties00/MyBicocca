plugins {
    alias(libs.plugins.mybicocca.android.library)
}

android {
    namespace = "it.attendance100.mybicocca.core.common"
}

dependencies {
    implementation(project(":core:resources"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.browser)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.coroutines.android)
}
