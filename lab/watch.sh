# Every 4 s the memory and the largest processes. Where the Mac stands still (this loop itself late, or the kernel
# says memory is critical) what there is is written down and the simulator is ended, so that the job can still report.
late=0; last=$(date +%s)
while sleep 4; do
  now=$(date +%s); gap=$((now-last)); last=$now
  level=$(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null)
  echo "== $(date -u +%H:%M:%S) gap $gap pressure $level load $(sysctl -n vm.loadavg)"
  vm_stat | grep -E 'Pages (free|active|wired|occupied)|Swapouts|Pageins' | tr -s ' ' | tr '\n' ';'; echo
  ps -axo pid,rss,pcpu,etime,state,comm | sort -k2 -rn 2>/dev/null | head -6 | awk '{n=split($6,p,"/"); print $1,int($2/1024)" MB",$3,$4,$5,p[n]}'
  if [ $gap -gt 25 ]; then late=$((late+1)); else late=0; fi
  if [ $late -ge 2 ] || [ $gap -gt 60 ]; then
    echo "RESCUE: the loop is $gap s late"
    ps -axo pid,rss,pcpu,state,comm | sort -k2 -rn 2>/dev/null | head -40
    pkill -9 -f com.apple.WebKit.WebContent; sleep 3; xcrun simctl shutdown all; break
  fi
done
