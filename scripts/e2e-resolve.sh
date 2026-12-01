#!/usr/bin/env bash
# Resolve sanctions false-positives as COMPLIANCE_OFFICER until the case clears
# the SCREENING_REVIEW gate, then report the final state + all assessments.
set -uo pipefail
BASE=http://localhost:3000/api/v1
OJ=/tmp/officer.txt
CID=$(cat /tmp/e2e_caseid.txt 2>/dev/null || echo "bf727d09-8e45-4a54-838e-3299911d05a4")
PY() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

echo "=== LOGIN as officer1 ==="
curl -s -c $OJ -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"officer1@gulftrade.ae","password":"Demo@12345"}' | PY "print('role:', d['user']['role'])"

getstate() {
  curl -s -b $OJ $BASE/cases/$CID | PY "print(d.get('case',{}).get('state',''))" 2>/dev/null
}

echo "case: $CID  start state: $(getstate)"
for i in 1 2 3 4 5; do
  ST=$(getstate)
  echo "--- iteration $i: state=$ST ---"
  if [ "$ST" != "SCREENING_REVIEW" ]; then echo "cleared the review gate"; break; fi
  RESP=$(curl -s -b $OJ -X POST $BASE/cases/$CID/sanctions-review -H 'Content-Type: application/json' \
    -d '{"decision":"FALSE_POSITIVE_CONFIRMED","rationale":"Name-only fuzzy match against unrelated entity; no identifier corroboration (different country, registration, address). Confirmed false positive."}')
  echo "  resolve: $(echo "$RESP" | PY "print(json.dumps(d))" 2>/dev/null | head -c 200)"
  # wait for re-orchestration to settle
  for w in 1 2 3 4 5 6 7 8 9 10; do sleep 3; NS=$(getstate); [ "$NS" != "SCREENING_REVIEW" ] && [ "$NS" != "SCREENING" ] && break; done
  sleep 2
done

echo "=== FINAL STATE: $(getstate) ==="
