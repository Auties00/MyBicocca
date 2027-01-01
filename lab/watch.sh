# Every 4 s the memory and the largest processes by their whole names. Where much is wired, or the Mac stood still: the
# kernel's own list, and which process holds the graphics' surfaces (footprint). The simulator is ended only after 5 min of standstill.
last=$(date +%s); n=0; told=0
name() { awk '{pid=$1; a=$2; b=$3; $1=$2=$3=""; sub(/^.*\//,""); print "  " pid, a, int(b/1024) " MB", $0}'; }
kernel() { sudo -n zprint 2>/dev/null | grep -E 'MEMORY_(PTE|COMPRESSOR)|IOSurface  |IOGPUFamily.API|COUNT_WIRED  '; }
holders() {
  echo "-- $(date -u +%H:%M:%S) who holds surfaces"
  for p in $(ps -axo pid,rss,comm | grep -E 'simruntime|SimRender|WindowServer' | sort -k2 -rn | head -45 | awk '{print $1}'); do
    sudo -n footprint "$p" 2>/dev/null | awk -v p="$p" '/\[[0-9]+\]:/{h=$0} /IOSurface|IOAccelerator|Footprint/{if(/IOSurface|IOAccelerator/)print p, h, $0}'
  done
  echo "-- $(date -u +%H:%M:%S) end"
}
while sleep 4; do
  now=$(date +%s); gap=$((now-last)); last=$now; n=$((n+1))
  wired=$(vm_stat | awk '/wired/{gsub("[.]","");print int($4/64)}')
  echo "== $(date -u +%H:%M:%S) gap $gap wired $wired MB load $(sysctl -n vm.loadavg) $(ioclasscount IOSurface 2>/dev/null)"
  ps -axo pid,pcpu,rss,comm | sort -k3 -rn 2>/dev/null | head -8 | name
  if [ "$wired" -gt 2100 ] || [ $gap -gt 20 ] || [ $n = 10 ]; then
    kernel; echo "newest:"; ps -axo pid,pcpu,rss,comm | sort -k1 -rn | head -25 | name
    if [ $((now-told)) -gt 20 ]; then told=$now; holders >> lab-holders.txt 2>&1 & fi
  fi
  if [ $gap -gt 300 ]; then echo "RESCUE: the loop is $gap s late"; xcrun simctl shutdown all; break; fi
done
