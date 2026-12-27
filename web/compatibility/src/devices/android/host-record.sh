#!/bin/sh
# host-record.sh record <folder> <avd> | end <folder>
#
# What a lost emulator leaves behind. In the first wave (CI run 51976516744) both Android 9 Chrome part-2
# jobs lost their emulator about two hours in: adb found no device, the emulator's console refused its
# port, and nothing told whether the host's memory had run out or the emulator had crashed.
#
# record: once a minute, until the job's script ends it, the host's memory and load and the emulator's
# process (by the AVD it runs: this job's only) into <folder>/host-record.txt, and when that process is
# gone, the minute it went.
# end: the kernel's own lines about a killed or faulted process (the out-of-memory killer, a segfault)
# and the emulator's crash reports into <folder>/host-end.txt. The emulator is the emulator runner's child,
# not this job's, so its exit code cannot be read; a kill or a fault is what the kernel says of it.
#
# Never fails the job, and holds no output of the step open: the caller sends this one's to a file.
mode=$1
folder=$2
avd=$3
[ -n "$folder" ] || { echo "host-record.sh: no folder named"; exit 0; }
mkdir -p "$folder" 2>/dev/null || exit 0

if [ "$mode" = record ]; then
	out="$folder/host-record.txt"
	pattern="qemu-system.* -avd $avd( |$)"
	seen=no
	# Written once: what the end lists as made during the job is newer than this.
	date -u +%Y-%m-%dT%H:%M:%SZ >"$folder/host-start.txt" 2>/dev/null
	while :; do
		{
			echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ)"
			free -m | awk 'NR > 1 { print "  " $0 }'
			echo "  load $(cut -d' ' -f1-3 /proc/loadavg)"
			pid=$(pgrep -f "$pattern" | head -n 1)
			if [ -n "$pid" ]; then
				seen=yes
				echo "  emulator $(ps -o pid=,rss=,vsz=,pcpu=,etime=,stat= -p "$pid" 2>/dev/null | awk '{ printf "pid %s, resident %d MB, virtual %d MB, cpu %s%%, running %s, state %s", $1, $2 / 1024, $3 / 1024, $4, $5, $6 }')"
			elif [ "$seen" = yes ]; then
				echo "  emulator gone"
			else
				echo "  emulator not started yet"
			fi
			# The four largest processes, by resident memory (the emulator among them while it runs).
			ps -eo rss=,comm= --sort=-rss 2>/dev/null | awk 'NR <= 4 { printf "  %s %d MB\n", $2, $1 / 1024 }'
		} >>"$out" 2>/dev/null
		sleep 60
	done
fi

if [ "$mode" = end ]; then
	out="$folder/host-end.txt"
	{
		echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ)"
		# Which log answered is said, so that no line found and no log read are told apart.
		kernel=$(mktemp)
		if sudo -n dmesg -T >"$kernel" 2>/dev/null; then from="sudo dmesg"
		elif journalctl -k --no-pager >"$kernel" 2>/dev/null; then from="journalctl -k"
		elif dmesg -T >"$kernel" 2>/dev/null; then from="dmesg"
		else from=""; fi
		if [ -n "$from" ]; then
			echo "The kernel's lines about a killed or faulted process ($from, $(wc -l <"$kernel") lines read):"
			grep -iE 'out of memory|oom-kill|oom_reaper|killed process|segfault|general protection|traps:|qemu' "$kernel" | tail -n 40 | grep . || echo "  none"
		else
			echo "The kernel's log could not be read"
		fi
		rm -f "$kernel"
		# Their names, sizes and times only: a report holds the emulator's memory, which is not for a public log.
		echo "The emulator's crash reports:"
		find "$HOME/.android" /tmp -path '*emu-crash*' -type f -newer "$folder/host-start.txt" -exec ls -l --time-style=+%H:%M:%S {} + 2>/dev/null | awk '{ print "  " $6, $5, $7 }' | head -n 20 | grep . || echo "  none"
		echo "The host's memory now:"
		free -m
	} >>"$out" 2>&1
fi
exit 0
