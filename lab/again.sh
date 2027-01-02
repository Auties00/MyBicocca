# After the suite: six more first boots on this Mac, each of a simulator just made, given 6 minutes.
TYPE=$1; RUNTIME=com.apple.CoreSimulator.SimRuntime.iOS-26-0
xcrun simctl shutdown all; sleep 5
for n in 1 2 3 4 5 6; do
  U=$(xcrun simctl create "lab $n" "$TYPE" $RUNTIME) || { echo "LAB make failed"; continue; }
  b=$(date +%s); xcrun simctl boot $U
  xcrun simctl bootstatus $U -b > /dev/null 2>&1 & P=$!
  while kill -0 $P 2>/dev/null && [ $(($(date +%s)-b)) -lt 360 ]; do sleep 1; done
  if kill -0 $P 2>/dev/null; then kill -9 $P; echo "LAB more $n: NOT BOOTED in 360 s"; node "$(dirname "$0")/dead.mjs" $U; else echo "LAB more $n: booted in $(($(date +%s)-b)) s"; fi
  xcrun simctl shutdown $U; xcrun simctl delete $U
done
