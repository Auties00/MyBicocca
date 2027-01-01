while sleep 8; do
  echo "== $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg)"
  vm_stat | grep -E 'Pages (free|active|wired|occupied)' | tr -s ' ' | tr '\n' ';'; echo
  ps -axo pid,rss,pcpu,etime,comm | sort -k2 -rn 2>/dev/null | head -7 | cut -c1-170
done
