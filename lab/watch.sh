# Every 8 s the Mac's memory and its largest processes; a web content process busy twice in a row is sampled.
busy=0
while sleep 8; do
  echo "== $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) swap $(sysctl -n vm.swapusage)"
  vm_stat | grep -E 'Pages (free|active|wired|occupied)' | tr -s ' ' | tr '\n' ';'; echo
  ps -axo pid,rss,pcpu,etime,comm | sort -k2 -rn | head -7 | cut -c1-170
  w=$(ps -axo pid,pcpu,comm | grep 'com.apple.WebKit.WebContent' | grep -v grep | sort -k2 -rn | head -1)
  p=$(echo $w | cut -d' ' -f1); c=$(echo $w | cut -d' ' -f2 | cut -d. -f1)
  echo "web $w"
  if [ "${c:-0}" -gt 60 ]; then busy=$((busy+1)); else busy=0; fi
  if [ $busy = 3 ] || [ $busy = 12 ]; then timeout 60 sample $p 2 -file lab-sample-$(date -u +%H%M%S).txt >/dev/null 2>&1; fi
done
