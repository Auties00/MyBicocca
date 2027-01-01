# Every 4 s the memory: the system's, the largest processes, and who holds what is wired (the kernel's own list, the
# graphics' objects). Where the Mac stands still the simulator is ended, so that the job can still report.
late=0; last=$(date +%s); n=0
kernel() { sudo -n zprint 2>/dev/null | awk '/VM_KERN|wired|IOSurface|IOKit|GPU|Graphics|compress/' | head -60; }
echo "## the kernel's list at the start"; kernel; ioclasscount 2>/dev/null | grep -iE "surface|accel|AGX|paravirt" | head -20
while sleep 4; do
  now=$(date +%s); gap=$((now-last)); last=$now; n=$((n+1))
  echo "== $(date -u +%H:%M:%S) gap $gap pressure $(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null) load $(sysctl -n vm.loadavg)"
  vm_stat | grep -E 'Pages (free|active|wired|occupied)|Swapouts|Pageins' | tr -s ' ' | tr '\n' ';'; echo
  wired=$(vm_stat | awk '/wired/{gsub("[.]","");print int($4/64)}')
  ps -axo pid,rss,pcpu,etime,state,comm | sort -k2 -rn 2>/dev/null | head -6 | awk '{m=split($6,p,"/"); print $1,int($2/1024)" MB",$3,$4,$5,p[m]}'
  ps -axo pid,pcpu,rss,comm | sort -k2 -rn 2>/dev/null | head -4 | awk '{m=split($4,p,"/"); print "cpu",$1,$2,int($3/1024)" MB",p[m]}'
  ioclasscount IOSurface 2>/dev/null
  if [ "$wired" -gt 2150 ] || [ $((n % 15)) = 0 ]; then echo "## wired $wired MB"; kernel; fi
  if [ $gap -gt 25 ]; then late=$((late+1)); else late=0; fi
  if [ $late -ge 2 ] || [ $gap -gt 60 ]; then
    echo "RESCUE: the loop is $gap s late"; kernel
    xcrun simctl shutdown all; break
  fi
done
