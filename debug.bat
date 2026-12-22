@echo off
rem Builds the debug APK with the project's Gradle wrapper (the same Gradle as Android Studio,
rem so neither throws away the other's up-to-date state) and installs it on the phone.
pushd "%~dp0android"
call .\gradlew.bat :apps:consumer:assembleDebug || goto :done
for %%f in (app\build\outputs\apk\debug\mybicocca-arm64-v8a-*.apk) do (
    adb -s 192.168.1.26:5555 install -r -t "%%f"
)
:done
popd
