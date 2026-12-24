pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        // Google's Maven Central mirror, for the tests only: Central answers CI with 429 for Robolectric's 165 MB jar.
        maven("https://maven-central.storage-download.googleapis.com/maven2/") {
            name = "MavenCentralMirror"
            content { includeGroup("org.robolectric") }
        }
        google()
        mavenCentral()
    }
}

rootProject.name = "Bissbilanz"
include(":shared")
include(":androidApp")
include(":wearProtocol")
include(":wearApp")
