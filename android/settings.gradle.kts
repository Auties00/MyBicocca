pluginManagement {
  includeBuild("build-logic")
  repositories {
    google {
      content {
        includeGroupByRegex("com\\.android.*")
        includeGroupByRegex("com\\.google.*")
        includeGroupByRegex("androidx.*")
      }
    }
    mavenCentral()
    gradlePluginPortal()
  }
  resolutionStrategy {
    eachPlugin {
      if (requested.id.id == "com.google.android.gms.oss-licenses-plugin") {
        useModule("com.google.android.gms:oss-licenses-plugin:${requested.version}")
      }
    }
  }
}
plugins {
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}
dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    google {
      content {
        includeGroupByRegex("com\\.android.*")
        includeGroupByRegex("com\\.google.*")
        includeGroupByRegex("androidx.*")
      }
    }
    mavenCentral()
    // Same-device Wireless Debugging pairing (libadb-android) and its ADB stack.
    maven {
      url = uri("https://jitpack.io")
      content {
        includeGroupAndSubgroups("com.github.MuntashirAkon")
      }
    }
  }
}

rootProject.name = "MyBicocca"
include(
    ":apps:consumer",
    ":apps:admin",
    ":core:resources",
    ":core:common",
    ":core:database",
    ":core:ui",
    ":domain",
    ":data",
    ":data-demo",
    ":feature:qr",
    ":feature:courseselection",
    ":feature:auth",
    ":feature:search",
    ":feature:attendance",
    ":feature:library",
    ":feature:map",
    ":feature:profile",
    ":feature:mensa",
    ":feature:calendar",
    ":feature:elearning",
    ":feature:career",
    ":feature:settings",
    ":feature:onboarding",
)
includeBuild("data-api")
