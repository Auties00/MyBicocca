#!/bin/sh
# end-emulator.sh <serial> <avd>: ends the job's own emulator once its suite is over, red or green, so that
# the emulator runner is not left waiting for it. There adb's emu kill came back after 16 ms, but the emulator
# never said that it was shutting down ("Wait for emulator ... to shutdown gracefully" in other jobs) and ran
# on, and the runner's step ended only at the job's 340-minute limit, from 20:15 to 22:34
# (android-34-foldable-chrome-3-part2, CI run 51976516744): most likely because the emulator and its helpers
# hold the step's output open. The runner's kill of an emulator already gone
# only says so (android-emulator-runner's killEmulator catches adb's error). Never fails the step: the
# suite's own exit code is the step's (web-compatibility-group.yml).
serial=$1
avd=$2
if [ -z "$serial" ] || [ -z "$avd" ]; then
	echo "end-emulator.sh: no serial or AVD named: nothing ended"
	exit 0
fi
timeout 60 adb -s "$serial" emu kill >/dev/null 2>&1 || echo "The emulator $serial did not take adb's emu kill within 60 s"
# Its process by the AVD it runs: only this job's emulator, on a machine of its own.
pattern="qemu-system.* -avd $avd( |$)"
i=0
while [ "$i" -lt 30 ] && pgrep -f "$pattern" >/dev/null 2>&1; do
	sleep 1
	i=$((i + 1))
done
if pgrep -f "$pattern" >/dev/null 2>&1; then
	if [ "$RUNNER_ENVIRONMENT" = github-hosted ]; then
		pkill -9 -f "$pattern" && echo "The emulator $serial ($avd) still ran 30 s after emu kill: its process was killed"
		# Its helpers were still there too, and one that stays keeps the step's output open as well.
		pkill -9 -f 'crashpad_handler|netsimd'
	else
		echo "The emulator $serial ($avd) still runs; it is killed only on a GitHub-hosted runner"
	fi
fi
exit 0
