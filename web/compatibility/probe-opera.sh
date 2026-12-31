# The scenarios, and whether Opera 105 keeps its password setting.
mkdir -p results/look
P=/data/data/com.opera.browser
root() { adb shell "su 0 sh -c '$1'" | tr -d '\r'; }
look() {
  {
    echo "== $1"
    root "ls -la $P/app_opera/prefs.json"
    root "grep -oE \"credentials_enable_[a-z]*.{0,8}\" $P/app_opera/prefs.json"
  } > "results/look/$1.txt" 2>&1
  cat "results/look/$1.txt"
}
try() { MYBICOCCA_RESULTS="results/$1" node src/cli/run.ts "$TARGET_ID"; code=$?; echo "== $1 ended with $code"; look "$1"; }
try as-is
exit $code
