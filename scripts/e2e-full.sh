#!/usr/bin/env bash
# Full pipeline: upload → confirm-intake → submit → poll orchestration → results
set -uo pipefail
BASE=http://localhost:3000/api/v1
CJ=/tmp/cc.txt
SETUP=/mnt/d/export-control/setup
PY() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

echo "=== 1. LOGIN ==="
curl -s -c $CJ -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"phase1-ceco@gulftrade.ae","password":"Demo@12345"}' \
  | PY "print('role:', d['user']['role'])"

echo "=== 2. UPLOAD DOC1 ==="
RESP=$(curl -s -b $CJ -X POST $BASE/cases/intake-document -F "file=@$SETUP/DOC1_Commercial_Invoice_Clean.pdf")
echo "$RESP" > /tmp/e2e_intake.json
CASE_ID=$(echo "$RESP" | PY "print(d['case_id'])")
echo "case_id: $CASE_ID"
echo "status: $(echo "$RESP" | PY "print(d.get('extraction_status'))") fields: $(echo "$RESP" | PY "print(d.get('extraction_field_count'))")"
echo "$RESP" | PY "[print('  ',f['field'],'=',repr(f['value'])) for f in d.get('extracted_fields',[])]"

echo "=== 3. CONFIRM INTAKE ==="
# Build confirm payload from extracted fields, normalising date & country
PAYLOAD=$(echo "$RESP" | python3 -c "
import json,sys,re
d=json.load(sys.stdin)
fields={f['field']:f['value'] for f in d.get('extracted_fields',[])}
MON={'jan':'01','feb':'02','mar':'03','apr':'04','may':'05','jun':'06','jul':'07','aug':'08','sep':'09','oct':'10','nov':'11','dec':'12'}
def isodate(s):
    if not s: return ''
    m=re.match(r'(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})',s)
    if m and m.group(2)[:3].lower() in MON: return f'{m.group(3)}-{MON[m.group(2)[:3].lower()]}-{int(m.group(1)):02d}'
    if re.match(r'\d{4}-\d{2}-\d{2}',s): return s[:10]
    return ''
CC={'france':'FR','uae':'AE','united arab emirates':'AE','germany':'DE','usa':'US','oman':'OM','saudi arabia':'SA'}
def cc(s):
    s=(s or '').strip()
    if re.match(r'^[A-Z]{2}\$',s): return s
    return CC.get(s.lower(),'')
dest=cc(fields.get('destination_country','')) or 'AE'
payload={
  'end_use_confirmed':True,
  'compliance_flags_reviewed':True,
  'confirmed_fields':{
    'case_ref':d.get('case_ref'),
    'destination_country':dest,
    'declared_end_use':'Installation and commissioning of electrical distribution systems at airport terminal',
    'invoice_number':fields.get('invoice_number',''),
    'incoterms':(fields.get('incoterms','') or '').split()[0],
    'currency':fields.get('currency',''),
    'ship_date':isodate(fields.get('ship_date','')),
  },
  'parties':[
    {'role':'EXPORTER','name':fields.get('exporter_name','Schneider Electric SE')[:60],'country_code':'FR'},
    {'role':'CONSIGNEE','name':fields.get('consignee_name','Al Futtaim Engineering LLC')[:60],'country_code':'AE'},
    {'role':'END_USER','name':fields.get('end_user_name','Dubai Airports Company LLC')[:60],'country_code':'AE'}
  ],
  'validation_overrides':{'exporter_mismatch_acknowledged':True,'ship_date_confirmed':True,'duplicate_document_reason':'test','duplicate_invoice_reason':'test'}
}
print(json.dumps(payload))
")
CONFIRM=$(curl -s -b $CJ -X POST $BASE/cases/$CASE_ID/confirm-intake -H 'Content-Type: application/json' -d "$PAYLOAD")
echo "$CONFIRM" | PY "print('confirm result:', json.dumps(d)[:300])"

echo "=== 4. SUBMIT (trigger orchestration) ==="
SUBMIT=$(curl -s -b $CJ -X POST $BASE/cases/$CASE_ID/submit -H 'Content-Type: application/json' -d '{}')
echo "$SUBMIT" | PY "print('submit:', json.dumps(d))"
echo "$CASE_ID" > /tmp/e2e_caseid.txt
