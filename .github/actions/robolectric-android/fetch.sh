#!/usr/bin/env bash
# Puts the Android jars that Robolectric runs the unit tests in where it looks for them, waiting and
# trying again when Maven Central refuses the runner for a while (429). Robolectric itself doesn't
# try again: a single refusal fails every test that needs the jar.
set -euo pipefail

# One for each SDK named in an @Config of the unit tests. The versions come with the Robolectric
# version (its DefaultSdkProvider); one missing here is still fetched by Robolectric, without retries.
VERSIONS=(
  7.1.0_r7-robolectric-r1-i7
  12-robolectric-7732740-i7
  13-robolectric-9030017-i7
  14-robolectric-10818077-i7
)

URL="${ROBOLECTRIC_REPO:-https://repo1.maven.org/maven2}/org/robolectric/android-all-instrumented"
DIR="$HOME/.m2/repository/org/robolectric/android-all-instrumented"
read -ra WAITS <<< "${ROBOLECTRIC_WAITS:-30 60 120 240}"

fetch() {
  local url="$1" out="$2" status wait
  for wait in "${WAITS[@]}" 0; do
    status=$(curl -sSL --connect-timeout 20 -o "$out.part" -w '%{http_code}' "$url") || status="no answer"
    if [ "$status" = 200 ]; then
      mv "$out.part" "$out"
      return
    fi
    rm -f "$out.part"
    case "$status" in
      429 | 5?? | "no answer") ;;
      *) break ;;
    esac
    [ "$wait" = 0 ] && break
    echo "::warning::Maven Central answered $status for ${url##*/}, trying again in ${wait}s"
    sleep "$wait"
  done
  echo "::error::Could not fetch $url (last answer: $status)"
  return 1
}

intact() {
  [ -f "$1" ] && [ -f "$1.sha512" ] && [ "$(sha512sum < "$1" | cut -d' ' -f1)" = "$(head -c 128 "$1.sha512")" ]
}

for version in "${VERSIONS[@]}"; do
  mkdir -p "$DIR/$version"
  for type in pom jar; do
    name="android-all-instrumented-$version.$type"
    file="$DIR/$version/$name"
    intact "$file" && continue
    fetch "$URL/$version/$name.sha512" "$file.sha512"
    fetch "$URL/$version/$name" "$file"
    intact "$file" || { echo "::error::$name doesn't match its checksum"; rm -f "$file" "$file.sha512"; exit 1; }
    echo "Fetched $name"
  done
done
