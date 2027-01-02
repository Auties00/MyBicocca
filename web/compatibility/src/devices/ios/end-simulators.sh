#!/bin/sh
# end-simulators.sh: ends every simulator and what runs them, where the machine's setup stopped and the next wave
# runs the target anyway. A Mac jammed by a simulator nobody needs took 54 minutes more for a job whose setup had
# stopped (ios-27.0-phone-2-part3, CI run 53256142926). Killed, not shut down: simctl gives no answer there, and each
# command takes long to start, so one names them all. By their paths, which all go through CoreSimulator (launchd_sim,
# the system's processes, the service); xcodebuild drives WebDriverAgent. Never fails the step.
if [ "$RUNNER_ENVIRONMENT" != github-hosted ]; then
	echo "The simulators are ended only on a GitHub-hosted runner"
	exit 0
fi
pattern='CoreSimulator|launchd_sim|xcodebuild|WebDriverAgent'
pkill -9 -f "$pattern" && echo "The simulators were ended"
# What launchd_sim started while it was being ended.
sleep 2
pkill -9 -f "$pattern"
exit 0
