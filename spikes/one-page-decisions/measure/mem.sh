#!/bin/bash
# measure/mem.sh [base] : renderer MB for the one page with 1 and 67 options of each story, Chromium at a desk
# and WebKit on a phone, three runs each; per option = (n67 - n1) / 66 on the medians.
base=${1:-http://127.0.0.1:4610}
cd "$(dirname "$0")/.."
med() { tr ' ' '\n' | grep -v '^$' | sort -n | sed -n 2p; }
for s in desk chip; do
  for b in chromium webkit; do
    ph=""; [ $b = webkit ] && ph="--phone"
    m1=""; m67=""; h1=""; h67=""; t67=""; e67=""
    for r in 1 2 3; do
      o1=$(node measure/mem.mjs $b "$base/?n=1&s=$s" 1 $ph 2>/dev/null)
      o67=$(node measure/mem.mjs $b "$base/?n=67&s=$s" 67 $ph 2>/dev/null)
      m1="$m1 $(echo $o1 | jq .rendererMB)"; m67="$m67 $(echo $o67 | jq .rendererMB)"
      h1="$h1 $(echo $o1 | jq .jsHeapMB)"; h67="$h67 $(echo $o67 | jq .jsHeapMB)"; t67="$t67 $(echo $o67 | jq .drawnMs)"; e67=$(echo $o67 | jq '"\(.drawn) drawn, \(.elements) elements, cls \(.cls)"')
    done
    a=$(echo $m1 | med); c=$(echo $m67 | med)
    echo "$s $b n1=[$m1 ] n67=[$m67 ] perOptionMB=$(echo "scale=2; ($c-$a)/66" | bc) jsHeap n1=[$h1 ] n67=[$h67 ] drawn67Ms=[$t67 ] $e67"
  done
done
