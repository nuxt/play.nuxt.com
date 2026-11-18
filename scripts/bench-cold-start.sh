#!/bin/sh
# Cold-start benchmark: opens the playground in a freshly started headless
# Chromium (agent-browser) per run and records the playground:* performance
# marks (ms since page load, one per step) once the
# preview has hydrated. The snapshot is fetched with ?nocache (no HTTP cache).
#   scripts/bench-cold-start.sh http://localhost:3000 [runs] [variants]
# variants: snapshot suffixes for ?snap=, "default" for nuxt-minimal itself.
BASE=${1:?base url}
RUNS=${2:-3}
VARIANTS=${3:-default}
for variant in $VARIANTS; do
  snap=""; [ "$variant" != default ] && snap="&snap=$variant"
  i=1
  while [ "$i" -le "$RUNS" ]; do
    agent-browser close >/dev/null 2>&1
    agent-browser open "about:blank" >/dev/null 2>&1
    agent-browser set viewport 1440 900 >/dev/null 2>&1
    agent-browser open "$BASE/?nocache$snap$EXTRA" >/dev/null 2>&1
    result="timeout"
    for _ in $(seq 1 30); do
      sleep 3
      r=$(agent-browser eval "JSON.stringify({ phase: document.querySelector('[data-testid=phase]')?.textContent?.trim(), cachedJs: performance.getEntriesByType('resource').filter(e => /_nuxt\/.*\.js$/.test(e.name)).every(e => e.transferSize === 0), marks: Object.fromEntries(performance.getEntriesByType('mark').filter(m => m.name.startsWith('playground:')).map(m => [m.name.slice(11), Math.round(m.startTime)])) })" 2>/dev/null | tail -1)
      case "$r" in *Ready*|*Error*) result="$r"; break ;; esac
    done
    echo "$variant run $i: $result"
    i=$((i + 1))
  done
done
