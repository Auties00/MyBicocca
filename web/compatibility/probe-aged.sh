# Chrome's hidden page came only on machines where Chrome had been there for an hour or more: the clock is set on.
mkdir -p results
adb shell settings put global auto_time 0
age() { adb root >/dev/null 2>&1; sleep 3; adb wait-for-device; N=$(( $(adb shell date +%s | tr -d '\r') + $1 )); adb shell "su 0 date @$N || date @$N"; adb shell date; }
one() { MYBICOCCA_ONLY="$1" MYBICOCCA_RESULTS="results/$2" node src/cli/run.ts "$TARGET_ID"; code=$?; echo "== $2 ended with $code"; [ $code = 0 ] || bad=1; }
one '^(page services|service worker update across a redeploy)$' young
age 10800
one '^(service worker update (across|after).*|time in (New York|Tokyo)|fixture (empty|huge))$' hours
age 172800
one '^(service worker update (across|after).*|time in (New York|Tokyo)|fixture (empty|huge))$' days
exit ${bad:-0}
