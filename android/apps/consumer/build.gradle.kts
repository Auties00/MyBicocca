import com.google.firebase.crashlytics.buildtools.gradle.CrashlyticsExtension
import java.io.StringReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Properties
import java.util.TimeZone

// Plugins
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.oss.licenses)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.google.services)
    alias(libs.plugins.firebase.crashlytics)
}

val keystoreProperties: Properties = Properties().apply {
    val content = providers.fileContents(rootProject.layout.projectDirectory.file("keystore.properties"))
        .asText
        .orNull
    if (content != null) {
        load(StringReader(content))
    }
}

fun signingCredential(propertyKey: String, environmentKey: String): String? =
    keystoreProperties.getProperty(propertyKey) ?: providers.environmentVariable(environmentKey).orNull

// Version state lives in version.properties (committed). Read via Gradle providers without
// mutating files at configuration time so Configuration Cache, Build Cache, and UP-TO-DATE checks
// stay valid across builds. Callers can override with -PbuildNumber=N.
val versionProps: Properties = Properties().apply {
    val content = providers.fileContents(layout.projectDirectory.file("version.properties"))
        .asText
        .get()
    load(StringReader(content))
}
val appBaseVersionName: String = versionProps.getProperty("baseVersion")?.trim()
    ?: error("version.properties is missing baseVersion")

val VERSION_CODE_FLOOR = 2_000_000_000

val appVersionCode: Int = VERSION_CODE_FLOOR + appBaseVersionName.split(".")
    .map { it.toIntOrNull() ?: 0 }
    .let { (it.getOrElse(0) { 0 }) * 10_000 + (it.getOrElse(1) { 0 }) * 100 + it.getOrElse(2) { 0 } }

val nightlyBaseVersionName: String = appBaseVersionName.split(".")
    .map { it.toIntOrNull() ?: 0 }
    .toMutableList()
    .apply { if (isNotEmpty()) this[lastIndex] += 1 }
    .joinToString(".")

fun gitProvider(vararg args: String): Provider<String> = providers.exec {
    workingDir = rootDir
    commandLine("git", *args)
    isIgnoreExitValue = true
}.let { result ->
    result.result.zip(result.standardOutput.asText) { execResult, out ->
        if (execResult.exitValue == 0) out.trim() else ""
    }
}

val requestedTasks = gradle.startParameter.taskNames
val buildTaskWords = listOf("assemble", "install", "bundle", "package", "build")
val buildTaskNames = requestedTasks.filter { task ->
    buildTaskWords.any { task.contains(it, ignoreCase = true) }
}
val isNightlyRequested = requestedTasks.any { it.contains("nightly", ignoreCase = true) }
val isDebugOnlyInvocation = buildTaskNames.isNotEmpty() && buildTaskNames.all { task ->
    task.contains("debug", ignoreCase = true) &&
        listOf("demo", "nightly", "release").none { task.contains(it, ignoreCase = true) }
}
// The demo for one kind of device alone: the screenshots' emulator installs that sooner. Not Android Studio's
// android.injected.build.abi, with which the plugin leaves the APK outside build/outputs.
val demoAbi: String? = providers.gradleProperty("demoAbi").orNull
val enableAllAbiSplits: Boolean = providers.gradleProperty("enableAbiSplits")
    .map { it.toBoolean() }
    .getOrElse(
        requestedTasks.any { task ->
            val lower = task.lowercase()
            lower.contains("nightly") ||
                (lower.contains("release") && !lower.contains("demorelease") && !lower.contains("devrelease"))
        }
    )

val nightlyVersionName: String = if (isNightlyRequested) {
    val hasTag = gitProvider("rev-parse", "--verify", "--quiet", "refs/tags/$appBaseVersionName")
        .getOrElse("")
        .isNotEmpty()
    val count = if (hasTag) {
        gitProvider("rev-list", "--count", "refs/tags/$appBaseVersionName..HEAD")
            .getOrElse("")
            .toIntOrNull()
    } else {
        null
    }
    "$nightlyBaseVersionName-nightly" + (count?.let { ".$it" } ?: "")
} else {
    "$nightlyBaseVersionName-nightly"
}

val buildNumber: String = providers.gradleProperty("buildNumber")
    .orElse(providers.environmentVariable("GITHUB_RUN_NUMBER"))
    .orElse(versionProps.getProperty("buildNumber")?.trim() ?: "0")
    .get()

// Android config
android {
    signingConfigs {
        create("release") {
            val storePath = signingCredential("storeFile", "KEYSTORE_FILE")
            if (storePath != null) {
                storeFile = rootProject.file(storePath)
                storePassword = signingCredential("storePassword", "KEYSTORE_PASSWORD")
                keyAlias = signingCredential("keyAlias", "KEY_ALIAS")
                keyPassword = signingCredential("keyPassword", "KEY_PASSWORD")
            }
        }
    }
    namespace = "it.attendance100.mybicocca"
    compileSdk = 37

    defaultConfig {
        applicationId = "it.attendance100.mybicocca"
        minSdk = 25
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appBaseVersionName
        manifestPlaceholders["buildNumber"] = buildNumber

        val commitSha: String = providers.environmentVariable("GITHUB_SHA")
            .map { it.take(7) }
            .orElse(gitProvider("rev-parse", "--short=7", "HEAD"))
            .getOrElse("")
        buildConfigField("String", "NIGHTLY_IDENTIFIER", "\"\"")
        buildConfigField("String", "COMMIT_SHA", "\"$commitSha\"")
        buildConfigField("String", "TELEMETRY_URL", "\"\"")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
        aidl = false
        resValues = false
        shaders = false
    }

    lint {
        checkReleaseBuilds = false
    }

    buildTypes {
        val telemetryUrl = "https://web.mybicocca.it/relay/x/telemetry"
        val isCi = providers.environmentVariable("GITHUB_ACTIONS").orNull == "true"
        val nightlyIdentifier = if (isCi && isNightlyRequested) {
            val epochSeconds = gitProvider("show", "-s", "--format=%ct", "HEAD").orNull?.toLongOrNull()
            val tz = TimeZone.getTimeZone("Europe/Rome")
            val format = SimpleDateFormat("dd MMM yyyy, HH:mm")
            format.timeZone = tz
            format.format(Date((epochSeconds ?: (System.currentTimeMillis() / 1000L)) * 1000L))
        } else {
            ""
        }

        debug {
            isCrunchPngs = false
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        release {
            buildConfigField("String", "TELEMETRY_URL", "\"$telemetryUrl\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
        }
        create("demo") {
            initWith(getByName("debug"))
            versionNameSuffix = "-demo"
            matchingFallbacks += listOf("debug")
            isCrunchPngs = false
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("demoRelease") {
            initWith(getByName("release"))
            // Installs next to the real app instead of replacing it.
            applicationIdSuffix = ".demo"
            versionNameSuffix = "-demo"
            buildConfigField("String", "TELEMETRY_URL", "\"\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("devRelease") {
            initWith(getByName("release"))
            versionNameSuffix = "-dev"
            buildConfigField("String", "TELEMETRY_URL", "\"\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("nightly") {
            initWith(getByName("release"))
            versionNameSuffix = "-nightly"
            buildConfigField("String", "NIGHTLY_IDENTIFIER", "\"$nightlyIdentifier\"")
            buildConfigField("String", "TELEMETRY_URL", "\"$telemetryUrl\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
        }
    }

    sourceSets {
        listOf("debug", "release", "nightly", "devRelease").forEach {
            getByName(it).java.directories.add("src/live/java")
            getByName(it).kotlin.directories.add("src/live/java")
        }
        // The golden fixtures the web app's tests read too, so both implementations are held to the same files.
        getByName("test").resources.directories.add("$rootDir/../common/fixtures")
        // The exported Room schemas, so the migration tests can build each older database.
        getByName("test").resources.directories.add("$rootDir/core/database/schemas")
        getByName("demoRelease").apply {
            java.directories.add("src/demo/java")
            kotlin.directories.add("src/demo/java")
            assets.directories.add("src/demo/assets")
            res.directories.add("src/demo/res")
            manifest.srcFile("src/demo/AndroidManifest.xml")
        }
    }

    splits {
        abi {
            val allAbis = listOf("armeabi-v7a", "arm64-v8a", "x86", "x86_64")
            reset()
            when {
                demoAbi != null -> {
                    isEnable = true
                    include(demoAbi)
                    isUniversalApk = false
                }
                isDebugOnlyInvocation -> {
                    isEnable = true
                    val deviceAbis = providers.gradleProperty("android.injected.build.abi").orNull
                        ?.split(',')?.map(String::trim)?.filter { it in allAbis }
                    include(*deviceAbis.orEmpty().ifEmpty { listOf("arm64-v8a") }.toTypedArray())
                    isUniversalApk = false
                }
                enableAllAbiSplits -> {
                    isEnable = true
                    include(*allAbis.toTypedArray())
                    isUniversalApk = true
                }
                else -> {
                    // demo, demoRelease, devRelease only need a single universal APK.
                    isEnable = false
                    isUniversalApk = true
                }
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
            excludes += "/META-INF/LICENSE.md"
            excludes += "/META-INF/LICENSE-notice.md"
            excludes += "/META-INF/NOTICE.md"
            excludes += "/META-INF/versions/9/OSGI-INF/MANIFEST.MF"
            excludes += "DebugProbesKt.bin"
        }
    }

    androidResources {
        noCompress += listOf("pmtiles", "gz")
        localeFilters += listOf("it", "en")
    }

    testOptions {
        unitTests {
            isReturnDefaultValues = true
            isIncludeAndroidResources = true
        }
    }
}

tasks.withType<Test>().configureEach {
    maxHeapSize = "2g"
    jvmArgs("-XX:MaxMetaspaceSize=1g")
    maxParallelForks = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)
    forkEvery = 40
}

tasks.register("printNightlyVersion") {
    val version = nightlyVersionName
    doLast { println(version) }
}

androidComponents {
    beforeVariants(selector().withBuildType("demo")) { builder ->
        builder.hostTests[com.android.build.api.variant.HostTestBuilder.UNIT_TEST_TYPE]?.enable = true
    }
    onVariants { variant ->
        val isNightly = variant.buildType == "nightly"
        val fileVersion = if (isNightly) nightlyVersionName else appBaseVersionName

        variant.outputs.forEach { variantOutput ->
            val output = variantOutput as com.android.build.api.variant.impl.VariantOutputImpl
            if (isNightly) output.versionName.set(fileVersion)

            val abi = output.filters.find { it.filterType.toString() == "ABI" }?.identifier
            val newName = if (abi != null) {
                "mybicocca-$abi-v$fileVersion.apk"
            } else {
                "mybicocca-universal-v$fileVersion.apk"
            }
            output.outputFileName = newName
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// Dependencies
dependencies {
    // Internal modules
    implementation(project(":core:resources"))
    implementation(project(":core:common"))
    implementation(project(":core:database"))
    implementation(project(":core:ui"))
    implementation(project(":domain"))
    implementation(project(":data"))
    "demoImplementation"(project(":data-demo"))
    "demoReleaseImplementation"(project(":data-demo"))

    implementation(project(":feature:qr"))
    implementation(project(":feature:courseselection"))
    implementation(project(":feature:auth"))
    implementation(project(":feature:search"))
    implementation(project(":feature:attendance"))
    implementation(project(":feature:library"))
    implementation(project(":feature:map"))
    implementation(project(":feature:profile"))
    implementation(project(":feature:mensa"))
    implementation(project(":feature:calendar"))
    implementation(project(":feature:elearning"))
    implementation(project(":feature:career"))
    implementation(project(":feature:settings"))
    implementation(project(":feature:onboarding"))

    // App shell Android & Compose dependencies
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.viewmodel.navigation3)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.splashscreen)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.animation.graphics)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.core)
    implementation(libs.androidx.navigation3.runtime)
    implementation(libs.androidx.navigation3.ui)
    implementation(libs.coil.compose)

    coreLibraryDesugaring(libs.desugar.jdk.libs)

    // Hilt (app root component + WorkManager factory)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.hilt.work)

    // Hidden API bypass for Application.attachBaseContext
    implementation(libs.hiddenapibypass)

    // Serialization (demo capture screenshot catalog)
    implementation(libs.kotlinx.serialization.json)

    // Unit Test dependencies (tests exercise all modules across the app)
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.mockk)
    testImplementation(libs.ktor.client.mock)
    testImplementation(libs.ktor.client.okhttp)
    testImplementation(libs.ktor.client.content.negotiation)
    testImplementation(libs.turbine)
    testImplementation(libs.truth)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core.ktx)
    testImplementation(libs.androidx.room.testing)
    testImplementation(libs.androidx.datastore.preferences)
    testImplementation(libs.hilt.android.testing)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(platform(libs.firebase.bom))
    testImplementation(libs.firebase.crashlytics)
    testImplementation(libs.firebase.config)
    kspTest(libs.hilt.compiler)

    // Android Test dependencies
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.androidx.test.espresso.core)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.mockk.android)
    androidTestImplementation(libs.truth)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}

tasks.withType<Test>().matching { it.name == "testDemoUnitTest" }.configureEach {
    filter.includeTestsMatching("it.attendance100.mybicocca.demo.*")
}

configurations.matching { it.name.endsWith("UnitTestRuntimeClasspath") }.configureEach {
    exclude(group = "org.conscrypt", module = "conscrypt-android")
}

tasks.register("demoCheck") {
    group = "verification"
    description = "Assembles the demo build and checks the screenshot catalogue against the app's routes."
    dependsOn("assembleDemo", "testDemoUnitTest")
}
