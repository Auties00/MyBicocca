set -u
id=$1; W=$GITHUB_WORKSPACE; bad=0
one() { # state, name, extra
  cd "$W/$1/web/compatibility"; echo "#### $1 $2"; MYBICOCCA_RESULTS="$W/out/$1-$2" node src/cli/run.ts "$id" > "$W/out/$1-$2.log" 2>&1; echo "exit $?"
  sed 's/\x1b\[[0-9;]*m//g' "$W/out/$1-$2.log" | grep -aE "^(ok|FAILED|skip)|^LAB|::error" | cut -c1-420
}
mkdir -p "$W/out"
export LAB_OUT="$W/out/lab"
MYBICOCCA_TEST_SUITE="$W/new/web/compatibility/src/suite/fixtures/lab/lab.ts" one new lab
export MYBICOCCA_ONLY='^(layer event|layer appointment-qr|layer onboarding-coffeecapp|time in Tokyo|swiping behind a dialog)$'
for n in 1 2; do one new $n; one old $n; done
