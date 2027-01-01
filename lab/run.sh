set -u
id=$1; W=$GITHUB_WORKSPACE; bad=0
one() { # state, name, extra
  cd "$W/$1/web/compatibility"; echo "#### $1 $2"; MYBICOCCA_RESULTS="$W/out/$1-$2" node src/cli/run.ts "$id" > "$W/out/$1-$2.log" 2>&1 || bad=1; echo "exit $bad"
  sed 's/\x1b\[[0-9;]*m//g' "$W/out/$1-$2.log" | grep -aE "^(ok|FAILED|skip)|^LAB|::error" | cut -c1-420
}
mkdir -p "$W/out"
export LAB_OUT="$W/out/lab" LAB_TOP=136
for l in $LABS; do MYBICOCCA_TEST_SUITE="$W/new/web/compatibility/src/suite/fixtures/lab/$l.ts" one new $l; done
export MYBICOCCA_ONLY="$ONLY"
export MYBICOCCA_ONLY='^(reduced motion: flows 1 of 2|axe layer onboarding-coffeecapp)$'; one new 1
export MYBICOCCA_ONLY='^(offline after a warm visit|service worker update while a download hangs|storage that never answers|axe layer onboarding-coffeecapp)$'; one new 2
export MYBICOCCA_ONLY='^(time in Rome|time in Tokyo|axe layer onboarding-coffeecapp)$'; one new 3
export MYBICOCCA_ONLY='^(storage lost before use [25]|a touch screen: coarse pointer, no hover|fixture huge|axe login|axe layer onboarding-coffeecapp)$'; one new 4
exit $bad
