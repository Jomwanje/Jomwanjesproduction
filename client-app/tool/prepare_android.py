import argparse
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path


ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Copy the Flutter Android wrapper and add the OAuth redirect."
    )
    parser.add_argument("scaffold", type=Path, help="Flutter-generated project folder")
    args = parser.parse_args()

    project_dir = Path(__file__).resolve().parents[1]
    source_android = args.scaffold / "android"
    target_android = project_dir / "android"
    if not source_android.is_dir():
        raise SystemExit(f"Flutter Android scaffold not found: {source_android}")

    shutil.copytree(source_android, target_android, dirs_exist_ok=True)
    manifest_path = target_android / "app" / "src" / "main" / "AndroidManifest.xml"
    tree = ET.parse(manifest_path)
    root = tree.getroot()
    application = root.find("application")
    if application is None:
        raise SystemExit(f"No Android application found in {manifest_path}")
    application.set(f"{{{ANDROID_NS}}}label", "Jomwanje's Pro App")
    has_internet_permission = any(
        element.tag == "uses-permission"
        and element.get(f"{{{ANDROID_NS}}}name") == "android.permission.INTERNET"
        for element in root
    )
    if not has_internet_permission:
        root.insert(
            0,
            ET.Element(
                "uses-permission",
                {f"{{{ANDROID_NS}}}name": "android.permission.INTERNET"},
            ),
        )
    activity = root.find(".//activity")
    if activity is None:
        raise SystemExit(f"No Android activity found in {manifest_path}")

    for existing in activity.findall("intent-filter"):
        data = existing.find("data")
        if (
            data is not None
            and data.get(f"{{{ANDROID_NS}}}scheme") == "com.jomwanjes.client"
        ):
            break
    else:
        intent_filter = ET.SubElement(activity, "intent-filter")
        ET.SubElement(intent_filter, "action", {f"{{{ANDROID_NS}}}name": "android.intent.action.VIEW"})
        ET.SubElement(intent_filter, "category", {f"{{{ANDROID_NS}}}name": "android.intent.category.DEFAULT"})
        ET.SubElement(intent_filter, "category", {f"{{{ANDROID_NS}}}name": "android.intent.category.BROWSABLE"})
        ET.SubElement(
            intent_filter,
            "data",
            {
                f"{{{ANDROID_NS}}}scheme": "com.jomwanjes.client",
                f"{{{ANDROID_NS}}}host": "login-callback",
                f"{{{ANDROID_NS}}}pathPrefix": "/",
            },
        )

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)
    gradle_path = target_android / "app" / "build.gradle.kts"
    gradle_script = gradle_path.read_text(encoding="utf-8")
    release_signing = """    signingConfigs {
        create("release") {
            val signingProperties = Properties()
            val signingPropertiesFile = rootProject.file("key.properties")
            if (signingPropertiesFile.exists()) {
                signingProperties.load(signingPropertiesFile.inputStream())
            }
            signingProperties.getProperty("keyAlias")?.let { keyAlias = it }
            signingProperties.getProperty("keyPassword")?.let { keyPassword = it }
            signingProperties.getProperty("storeFile")?.let { storeFile = file(it) }
            signingProperties.getProperty("storePassword")?.let { storePassword = it }
        }
    }

"""
    marker = "    buildTypes {"
    if marker not in gradle_script:
        raise SystemExit(f"Could not find buildTypes block in {gradle_path}")
    old_android_block = "android {"
    new_android_block = 'extensions.configure<com.android.build.api.dsl.ApplicationExtension>("android") {'
    if old_android_block in gradle_script:
        gradle_script = gradle_script.replace(old_android_block, new_android_block, 1)
    elif new_android_block not in gradle_script:
        raise SystemExit(f"Could not configure the Android Gradle DSL in {gradle_path}")
    flutter_compile_sdk = "compileSdk = flutter.compileSdkVersion"
    if flutter_compile_sdk in gradle_script:
        gradle_script = gradle_script.replace(flutter_compile_sdk, "compileSdk = 36", 1)
    elif "compileSdk = 36" not in gradle_script:
        raise SystemExit(f"Could not set Android compile SDK 36 in {gradle_path}")
    if "create(\"release\")" not in gradle_script:
        gradle_script = gradle_script.replace(marker, release_signing + marker, 1)
    debug_signing = 'signingConfig = signingConfigs.getByName("debug")'
    release_signing_reference = 'signingConfig = signingConfigs.getByName("release")'
    if debug_signing in gradle_script:
        gradle_script = gradle_script.replace(debug_signing, release_signing_reference)
    elif release_signing_reference not in gradle_script:
        raise SystemExit(f"Could not configure release signing in {gradle_path}")
    if not gradle_script.startswith("import java.util.Properties"):
        gradle_script = "import java.util.Properties\n\n" + gradle_script
    gradle_path.write_text(gradle_script, encoding="utf-8")


if __name__ == "__main__":
    main()
