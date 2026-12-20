plugins {
    id("com.android.application") version "8.13.0"
    kotlin("multiplatform") version "2.2.21"
    kotlin("plugin.serialization") version "2.2.21"
    id("org.jetbrains.compose") version "1.9.3"
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.21"
}

kotlin {
    jvmToolchain(21)
    androidTarget()
    listOf(iosArm64(), iosSimulatorArm64()).forEach { target ->
        target.binaries.framework {
            baseName = "TempoShared"
            isStatic = true
        }
    }
    sourceSets {
        commonMain.dependencies {
            implementation(compose.foundation)
            implementation(compose.material3)
            implementation(compose.components.resources)
            implementation("io.ktor:ktor-client-core:3.3.2")
            implementation("org.jetbrains.kotlinx:kotlinx-datetime:0.7.1")
            implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
        }
        commonTest.dependencies { implementation(kotlin("test")) }
        androidMain.dependencies {
            implementation("androidx.activity:activity-compose:1.10.1")
            implementation("io.ktor:ktor-client-okhttp:3.3.2")
        }
        iosMain.dependencies { implementation("io.ktor:ktor-client-darwin:3.3.2") }
    }
}

compose.resources { packageOfResClass = "tempo.resources" }

android {
    namespace = "ru.tempo.pilot"
    compileSdk = 36
    defaultConfig {
        val tempoHost = providers.gradleProperty("tempoHost").orElse("").get()
        require(tempoHost.isEmpty() || Regex("[a-z0-9]+(?:[.-][a-z0-9]+)+").matches(tempoHost))
        val showcase = providers.gradleProperty("tempoShowcase").orNull == "true"
        require(!showcase || tempoHost.isEmpty()) { "The showcase uses its own local server." }
        buildConfigField("String", "TEMPO_HOST", "\"$tempoHost\"")
        buildConfigField("boolean", "TEMPO_SHOWCASE", showcase.toString())
        manifestPlaceholders["tempoHost"] = tempoHost.ifEmpty { "tempo.invalid" }
        manifestPlaceholders["tempoLabel"] = if (showcase) "ТЕМП Демо" else "ТЕМП"
        manifestPlaceholders["tempoInviteScheme"] = if (showcase) "tempo-showcase" else "tempo"
        manifestPlaceholders["tempoEntryScheme"] = if (showcase) "ru.tempo.pilot.showcase" else "ru.tempo.pilot"
        applicationId = if (showcase) "ru.tempo.pilot.showcase" else "ru.tempo.pilot"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}
