"""Checks that MyBicocca's built-in Affluences x-app-version code is still accepted and current.

Affluences' /app/v4/apps/checkin validates x-app-version against a server-side allowlist of
published build codes and rejects unlisted codes with HTTP 400 error_invalid_version. Before a
code is retired, check-in flags it with buildOutdated or buildExpired and returns latestBuild
(from which the next 9-digit header code is latestBuild + "0").

Standard library only. Exit code 0 when the built-in default is accepted and current, 1 otherwise.
"""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

CHECKIN_URL = "https://api.affluences.com/app/v4/apps/checkin"
SPEC_PATH = Path(__file__).resolve().parents[3] / "common" / "specs" / "affluences" / "affluences.yaml"
DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36"
)


def read_spec_defaults() -> tuple[str, str]:
    text = SPEC_PATH.read_text(encoding="utf-8")
    version_match = re.search(
        r"wireName:\s*x-app-version\s*\n\s*default:\s*[\"']?(\d+)[\"']?",
        text,
    )
    if not version_match:
        raise RuntimeError(f"Could not find x-app-version default in {SPEC_PATH}")
    ua_match = re.search(r'User-Agent:\s*"([^"]+)"', text)
    return version_match.group(1), ua_match.group(1) if ua_match else DEFAULT_UA


def next_version_code(latest_build: str | None) -> str | None:
    if not latest_build:
        return None
    cleaned = latest_build.strip()
    if re.fullmatch(r"\d{8}", cleaned):
        return f"{cleaned}0"
    if re.fullmatch(r"\d{9}", cleaned):
        return cleaned
    return None


def main() -> int:
    version, user_agent = read_spec_defaults()
    payload = json.dumps({"deviceId": "mybicocca-ci-version-check", "deviceLang": "en"}).encode("utf-8")
    request = urllib.request.Request(
        CHECKIN_URL,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept-Language": "en",
            "User-Agent": user_agent,
            "x-app-version": version,
            "x-device-type": "android",
            "x-service-name": "mobile_app",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            status = response.status
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace")
        code = None
        try:
            code = json.loads(raw).get("error", {}).get("code")
        except Exception:
            pass
        if code == "error_invalid_version":
            print(
                f"Affluences rejected x-app-version {version!r} with error_invalid_version "
                f"(HTTP {exc.code}). Update the x-app-version default in "
                "common/specs/affluences/affluences.yaml to a current 9-digit build code "
                "(latestBuild + '0') and regenerate."
            )
        else:
            print(f"Affluences check-in failed with HTTP {exc.code}: {raw}")
        return 1

    if status not in (200, 201):
        print(f"Affluences check-in returned unexpected HTTP {status}: {body}")
        return 1

    try:
        data = json.loads(body).get("data") or {}
    except Exception as exc:
        print(f"Affluences check-in returned unreadable JSON ({exc}): {body}")
        return 1

    api_key = data.get("apiKey")
    latest_version = data.get("latestVersion")
    latest_build = data.get("latestBuild")
    build_outdated = bool(data.get("buildOutdated", False))
    build_expired = bool(data.get("buildExpired", False))

    if not api_key:
        print(f"Affluences check-in response did not include apiKey: {body}")
        return 1

    if build_outdated or build_expired:
        suggested = next_version_code(latest_build)
        flags = ", ".join(
            name for name, active in (("buildOutdated", build_outdated), ("buildExpired", build_expired)) if active
        )
        suggestion = (
            f"Update x-app-version in common/specs/affluences/affluences.yaml to {suggested} and regenerate."
            if suggested
            else "Update x-app-version in common/specs/affluences/affluences.yaml and regenerate."
        )
        print(
            f"Affluences x-app-version {version!r} is flagged {flags} "
            f"(latestVersion={latest_version!r}, latestBuild={latest_build!r}). {suggestion}"
        )
        return 1

    print(
        f"Affluences x-app-version {version} accepted and current "
        f"(latestVersion={latest_version}, latestBuild={latest_build})."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
