#!/usr/bin/env bash
# Clean fresh-case run: upload -> confirm-intake -> (sanctions gate) -> clear once
# via decisions -> orchestrate once -> report every agent result. No repeated
# manual state tampering, so the WORM audit chain stays intact.
set -uo pipefail
BASE=http://localhost:3000/api/v1
CJ=/tmp/cc.txt
DIR=/mnt/d/export-control
SETUP=$DIR/setup
PY() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

echo "=== LOGIN ==="
curl -s -c $CJ -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"phase1-ceco@gulftrade.ae","password":"Demo@12345"}' | PY "print('role:',d['user']['role'])"

echo "=== UPLOAD DOC1 ==="
RESP=$(curl -s -b $CJ -X POST $BASE/cases/intake-document -F "file=@$SETUP/DOC1_Commercial_Invoice_Clean.pdf")
CID=$(echo "$RESP" | PY "print(d['case_id'])")
echo "case_id=$CID fields=$(echo "$RESP" | PY "print(d.get('extraction_field_count'))")"
echo "$CID" > /tmp/clean_caseid.txt

echo "=== CONFIRM INTAKE (with rich product specs) ==="
PAYLOAD=$(echo "$RESP" | python3 -c "
import json,sys,re
d=json.load(sys.stdin)
f={x['field']:x['value'] for x in d.get('extracted_fields',[])}
MON={'jan':'01','feb':'02','mar':'03','apr':'04','may':'05','jun':'06','jul':'07','aug':'08','sep':'09','oct':'10','nov':'11','dec':'12'}
def iso(s):
    m=re.match(r'(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})',s or '')
    if m and m.group(2)[:3].lower() in MON: return f'{m.group(3)}-{MON[m.group(2)[:3].lower()]}-{int(m.group(1)):02d}'
    return s[:10] if re.match(r'\d{4}-\d{2}-\d{2}',s or '') else ''
p={
 'end_use_confirmed':True,'compliance_flags_reviewed':True,
 'confirmed_fields':{
   'case_ref':d.get('case_ref'),'destination_country':'AE',
   'declared_end_use':'Installation and commissioning of electrical distribution switchgear at airport terminal; civilian infrastructure.',
   'invoice_number':f.get('invoice_number',''),'incoterms':(f.get('incoterms','') or 'CIF').split()[0],
   'currency':f.get('currency','USD'),'ship_date':iso(f.get('ship_date','')),
   'product_description':'Schneider NSX160F MCCB 160A 3P 690V 36kA thermal-magnetic IEC 60947-2 low-voltage switchgear',
   'product_name':'Schneider NSX160F Circuit Breaker','part_number':'SCHNEIDER-NSX160F','quantity':'50','country_of_origin':'FR',
 },
 'parties':[
   {'role':'EXPORTER','name':'Schneider Electric SE','country_code':'FR'},
   {'role':'CONSIGNEE','name':'Al Futtaim Engineering LLC','country_code':'AE'},
   {'role':'END_USER','name':'Dubai Airports Company LLC','country_code':'AE'}
 ],
 'validation_overrides':{'exporter_mismatch_acknowledged':True,'ship_date_confirmed':True,'duplicate_document_reason':'test','duplicate_invoice_reason':'test'}
}
print(json.dumps(p))
")
echo "confirm: $(curl -s -b $CJ -X POST $BASE/cases/$CID/confirm-intake -H 'Content-Type: application/json' -d "$PAYLOAD" | PY "print(d.get('state'),d.get('status'))")"

echo "=== wait for screening, enrich product specs in DB, clear hits once ==="
sleep 10
node --env-file $DIR/.env -e "
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const CID='$CID';
(async()=>{
  const specs={voltage_rating_v:690,current_rating_a:160,interrupting_capacity_ka:36,poles:3,frequency_hz:50,standard:'IEC 60947-2'};
  await pool.query(\"UPDATE products SET specifications=\$2::jsonb WHERE id IN (SELECT product_id FROM case_products WHERE case_id=\$1)\",[CID,JSON.stringify(specs)]);
  await pool.end();
})();
"
node --env-file $DIR/.env $DIR/scripts/clear-all-hits.js $CID 2>&1 | tail -1

echo "=== ORCHESTRATE (single pass, skip-screening guard) ==="
node --env-file $DIR/.env $DIR/scripts/trigger-orchestration.js $CID 2>&1 | grep -E "RESULT|FINAL"
