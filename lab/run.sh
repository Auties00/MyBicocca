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
for n in 1 2 3; do one new $n; done; case "$id" in *32*) ;; *) export MYBICOCCA_ONLY="^layer onboarding-pin$"; for n in 4 5 6 7 8 9 10 11 12; do one new $n; done;; esac
exit $bad
