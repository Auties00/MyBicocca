# After the suite: four more first boots on this Mac, each of a simulator just made, given 6 minutes; the boot's own words are kept.
TYPE=$1; RUNTIME=com.apple.CoreSimulator.SimRuntime.iOS-26-0; L="$(cd "$(dirname "$0")" && pwd)"
xcrun simctl shutdown all; sleep 5; node "$L/cache.mjs" look "after the suite"
for n in 1 2 3 4; do
  U=$(xcrun simctl create "lab $n" "$TYPE" $RUNTIME) || { echo "LAB make failed"; continue; }
  b=$(date +%s); xcrun simctl boot $U
  script -q words-$n.txt xcrun simctl bootstatus $U -b -d > /dev/null 2>&1 < /dev/null & P=$!
  while kill -0 $P 2>/dev/null && [ $(($(date +%s)-b)) -lt 360 ]; do sleep 1; done
  if kill -0 $P 2>/dev/null; then kill -9 $P; echo "LAB more $n: NOT BOOTED in 360 s"; node "$L/dead.mjs" $U; else echo "LAB more $n: booted in $(($(date +%s)-b)) s"; fi
  [ $n = 1 ] && { echo "LAB the words of a boot:"; tr '\r' '\n' < words-1.txt | cut -c1-200 | head -40; }
  xcrun simctl shutdown $U; xcrun simctl delete $U
done
