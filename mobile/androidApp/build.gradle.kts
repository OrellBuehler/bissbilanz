plugins {
    alias(libs.plugins.androidApplication)
    alias(libs.plugins.kotlinMultiplatform)
    alias(libs.plugins.kotlinSerialization)
    alias(libs.plugins.compose.compiler)
    alias(libs.plugins.sentry)
    alias(libs.plugins.kover)
    alias(libs.plugins.roborazzi)
    alias(libs.plugins.ksp)
}

val sentryAuthToken = System.getenv("SENTRY_AUTH_TOKEN")

kotlin {
    androidTarget {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }

    sourceSets {
        androidMain.dependencies {
            implementation(project(":shared"))
            implementation(project(":wearProtocol"))
            implementation(libs.kotlinx.serialization.json)
        }
    }
}

// Generates the App Functions service, its function ids and the XML schema the platform indexes.
dependencies {
    add("kspAndroid", libs.appfunctions.compiler)
}

val appVersion = (findProperty("APP_VERSION") as? String)?.trimStart('v') ?: "dev"
val buildNumber = (findProperty("BUILD_NUMBER") as? String)?.toIntOrNull() ?: 0
// versionCode must strictly increase across every Play upload, including re-runs for
// the same tag. Semver alone made re-runs collide (v1.29.0), so the workflow run
// number is folded in; both terms only ever grow. The old scheme's max was 13000
// (v1.30.0), which any semver*1000 value exceeds.
val computedVersionCode =
    if (appVersion != "dev") {
        val parts = appVersion.split(".").map { it.toIntOrNull() ?: 0 }
        val semverCode = parts.getOrElse(0) { 0 } * 10000 + parts.getOrElse(1) { 0 } * 100 + parts.getOrElse(2) { 0 }
        (semverCode * 1000 + buildNumber).coerceAtLeast(1)
    } else {
        1
    }

android {
    namespace = "com.bissbilanz.android"
    compileSdk {
        version =
            release(37) {
                minorApiLevel = 1
            }
    }

    defaultConfig {
        applicationId = "com.bissbilanz.android"
        minSdk = 26
        targetSdk = 36
        versionCode = computedVersionCode
        versionName = appVersion
        buildConfigField("String", "SENTRY_DSN", "\"${findProperty("SENTRY_DSN") ?: System.getenv("SENTRY_DSN") ?: ""}\"")
        buildConfigField("String", "BASE_URL", "\"https://bissbilanz.orellbuehler.ch\"")
        buildConfigField("String", "TEST_AUTH_TOKEN", "\"\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        create("release") {
            val ksFile = System.getenv("ANDROID_KEYSTORE_FILE")
            if (ksFile != null) {
                storeFile = file(ksFile)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "BASE_URL", "\"http://10.0.2.2:4000\"")
            buildConfigField("String", "TEST_AUTH_TOKEN", "\"test-integration-token\"")
        }
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    // Without this, a missing ANDROID_KEYSTORE_FILE silently produces an *unsigned*
    // release AAB (the signing config exists but is empty). Fail instead.
    tasks.matching { it.name == "bundleRelease" || it.name == "assembleRelease" }.configureEach {
        doFirst {
            check(System.getenv("ANDROID_KEYSTORE_FILE") != null) {
                "ANDROID_KEYSTORE_FILE is not set — refusing to build an unsigned release artifact"
            }
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        disable += "NullSafeMutableLiveData"
        // HardcodedText is promoted to error in lint.xml (i18n sweep, issue #337) — keep
        // failing the build on lint errors so it's actually enforced.
        abortOnError = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            // The screenshot tests load full-size images; Gradle's default of 512 MB runs out.
            all { it.maxHeapSize = "2g" }
        }
    }

    dependencies {
        implementation(platform(libs.compose.bom))
        implementation(libs.compose.ui)
        implementation(libs.compose.ui.tooling.preview)
        implementation(libs.compose.material3)
        implementation(libs.compose.material.icons)
        implementation(libs.compose.navigation)
        implementation(libs.activity.compose)
        implementation(libs.lifecycle.runtime.compose)
        implementation(libs.lifecycle.viewmodel.compose)
        implementation(libs.koin.android)
        implementation(libs.koin.compose)
        implementation(libs.kotlinx.datetime)
        implementation(libs.camerax.core)
        implementation(libs.camerax.camera2)
        implementation(libs.camerax.lifecycle)
        implementation(libs.camerax.view)
        implementation(libs.mlkit.barcode)
        implementation(libs.mlkit.text)
        implementation(libs.zxing.core)
        implementation(libs.mlkit.subject.segmentation)
        implementation(libs.browser)
        // Per-app languages: AppCompatDelegate.setApplicationLocales is the platform
        // LocaleManager on API 33+ and a backport below it (minSdk is 26).
        implementation(libs.appcompat)
        // NotificationCompat.ProgressStyle and setRequestPromotedOngoing (the fasting Live
        // Update) need 1.17 or later; declared so a transitive downgrade cannot drop them.
        implementation(libs.androidx.core)
        implementation(libs.sentry.android)
        implementation(libs.coil.compose)
        implementation(libs.coil.network.okhttp)
        implementation(libs.okhttp)
        implementation(libs.glance.appwidget)
        implementation(libs.health.connect)
        implementation(libs.play.services.wearable)
        implementation(libs.kotlinx.coroutines.play.services)
        implementation(libs.work.runtime)
        implementation(libs.reorderable)
        implementation(libs.guava)
        implementation(libs.appfunctions)
        debugImplementation(libs.compose.ui.tooling)
        testImplementation(libs.kotlin.test)
        testImplementation(libs.kotlin.test.junit)
        testImplementation(libs.mockk)
        testImplementation(libs.kotlinx.coroutines.test)
        testImplementation(libs.turbine)
        testImplementation(libs.compose.ui.test.junit4)
        testImplementation(libs.robolectric)
        testImplementation(libs.roborazzi)
        testImplementation(libs.roborazzi.compose)
        testImplementation(libs.navigation.testing)
        debugImplementation(libs.compose.ui.test.manifest)
        androidTestImplementation(platform(libs.compose.bom))
        androidTestImplementation(libs.compose.ui.test.junit4.android)
        androidTestImplementation(libs.test.runner)
        androidTestImplementation(libs.test.rules)
        androidTestImplementation(libs.test.espresso.core)
    }
}

// The exercise catalogue is generated once for every platform (training-data/dist); the app
// reads it as assets/training/*.json.
abstract class CopyTrainingData : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val source: DirectoryProperty

    @get:OutputDirectory
    abstract val output: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun copy() {
        files.sync {
            from(source)
            into(output.dir("training"))
        }
    }
}

val copyTrainingData =
    tasks.register<CopyTrainingData>("copyTrainingData") {
        source.set(rootProject.layout.projectDirectory.dir("../training-data/dist"))
    }

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(copyTrainingData, CopyTrainingData::output)
    }
}

roborazzi {
    outputDir.set(file("src/test/screenshots"))
}

sentry {
    org.set("orells-organization")
    projectName.set("bissbilanz")
    authToken.set(sentryAuthToken)
    includeProguardMapping.set(true)
    autoUploadProguardMapping.set(!sentryAuthToken.isNullOrBlank())
    autoInstallation { enabled.set(false) }
    tracingInstrumentation { enabled.set(false) }
}
