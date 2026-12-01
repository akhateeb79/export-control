#!/usr/bin/env bash
# Complete pipeline proof: fresh case → upload → confirm-intake (with product) →
# submit → clear sanctions → orchestrate → report all agent results.
set -uo pipefail
BASE=http://localhost:3000/api/v1
CJ=/tmp/cc.txt; OJ=/tmp/officer.txt
SETUP=/mnt/d/export-control/setup
DIR=/mnt/d/export-control
PY() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

echo "=== 1. LOGIN (ceco) ==="
curl -s -c $CJ -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"phase1-ceco@gulftrade.ae","password":"Demo@12345"}' | PY "print('role:', d['user']['role'])"

echo "=== 2. UPLOAD DOC1 ==="
RESP=$(curl -s -b $CJ -X POST $BASE/cases/intake-document -F "file=@$SETUP/DOC1_Commercial_Invoice_Clean.pdf")
CASE_ID=$(echo "$RESP" | PY "print(d['case_id'])")
echo "case_id: $CASE_ID  status: $(echo "$RESP" | PY "print(d.get('extraction_status'))")  fields: $(echo "$RESP" | PY "print(d.get('extraction_field_count'))")"
echo "$CASE_ID" > /tmp/e2e_caseid.txt

echo "=== 3. CONFIRM INTAKE (with product) ==="
PAYLOAD=$(echo "$RESP" | python3 -c "
import json,sys,re
d=json.load(sys.stdin)
f={x['field']:x['value'] for x in d.get('extracted_fields',[])}
MON={'jan':'01','feb':'02','mar':'03','apr':'04','may':'05','jun':'06','jul':'07','aug':'08','sep':'09','oct':'10','nov':'11','dec':'12'}
def iso(s):
    m=re.match(r'(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})',s or '')
    if m and m.group(2)[:3].lower() in MON: return f'{m.group(3)}-{MON[m.group(2)[:3].lower()]}-{int(m.group(1)):02d}'
    return s[:10] if re.match(r'\d{4}-\d{2}-\d{2}',s or '') else ''
payload={
 'end_use_confirmed':True,'compliance_flags_reviewed':True,
 'confirmed_fields':{
   'case_ref':d.get('case_ref'),'destination_country':'AE',
   'declared_end_use':'Installation and commissioning of electrical distribution systems at airport terminal',
   'invoice_number':f.get('invoice_number',''),'incoterms':(f.get('incoterms','') or 'CIF').split()[0],
   'currency':f.get('currency','USD'),'ship_date':iso(f.get('ship_date','')),
   'product_description':f.get('product_description','Compact Circuit Breaker NSX160F'),
   'product_name':'Schneider NSX160F Circuit Breaker',
   'part_number':f.get('part_number','SCHNEIDER-NSX160F'),'quantity':f.get('quantity','50'),
   'country_of_origin':'FR',
 },
 'parties':[
   {'role':'EXPORTER','name':f.get('exporter_name','Schneider Electric SE')[:60],'country_code':'FR'},
   {'role':'CONSIGNEE','name':f.get('consignee_name','Al Futtaim Engineering LLC')[:60],'country_code':'AE'},
   {'role':'END_USER','name':f.get('end_user_name','Dubai Airports Company LLC')[:60],'country_code':'AE'}
 ],
 'validation_overrides':{'exporter_mismatch_acknowledged':True,'ship_date_confirmed':True,'duplicate_document_reason':'test','duplicate_invoice_reason':'test'}
}
print(json.dumps(payload))
")
echo "$(curl -s -b $CJ -X POST $BASE/cases/$CASE_ID/confirm-intake -H 'Content-Type: application/json' -d "$PAYLOAD" | PY "print('confirm:', d.get('state'), d.get('status'))")"

echo "=== 4. Wait for sanctions gate, then CLEAR hits + ORCHESTRATE ==="
sleep 8
node --env-file $DIR/.env $DIR/scripts/clear-all-hits.js $CASE_ID >/dev/null 2>&1
node --env-file $DIR/.env $DIR/scripts/trigger-orchestration.js $CASE_ID 2>&1 | grep -E "RESULT|FINAL"
