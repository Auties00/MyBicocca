plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.ksp)
}

android {
    namespace = "it.attendance100.mybicocca.core.database"
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    api(libs.androidx.room.runtime)
    api(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.kotlinx.serialization.json)
}
