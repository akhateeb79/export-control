#!/usr/bin/env bash
# End-to-end pipeline driver: login → upload docs → confirm intake → submit → poll → report
set -uo pipefail
BASE=http://localhost:3000/api/v1
CJ=/tmp/cc.txt
SETUP=/mnt/d/export-control/setup
j() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }

echo "=== 1. LOGIN ==="
curl -s -c $CJ -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"phase1-ceco@gulftrade.ae","password":"Demo@12345"}' \
  | j "d['user']['role']" | sed 's/^/role: /'

echo "=== 2. UPLOAD DOCS (all 4) ==="
CASE_ID=""
for f in DOC1_Commercial_Invoice_Clean DOC2_PackingList_BillOfLading DOC3_EndUserCertificate_HighRisk DOC4_PurchaseOrder_Bilingual; do
  RESP=$(curl -s -b $CJ -X POST $BASE/cases/intake-document -F "file=@$SETUP/$f.pdf")
  CID=$(echo "$RESP" | j "d.get('case_id','')")
  STATUS=$(echo "$RESP" | j "d.get('extraction_status','')")
  NFIELDS=$(echo "$RESP" | j "d.get('extraction_field_count',0)")
  echo "  $f -> case=$CID status=$STATUS fields=$NFIELDS"
  [ -z "$CASE_ID" ] && CASE_ID="$CID"
  echo "$RESP" > /tmp/intake_$f.json
done
echo "Primary case: $CASE_ID"

echo "=== 3. INSPECT EXTRACTED FIELDS (primary) ==="
cat /tmp/intake_DOC1_Commercial_Invoice_Clean.json | python3 -c "
import json,sys
d=json.load(sys.stdin)
for f in d.get('extracted_fields',[]):
    print(f\"  {f['field']}: {f['value']} ({f.get('confidence_score')})\")"
