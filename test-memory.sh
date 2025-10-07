#!/bin/bash

echo "🧠 MEMORY TEST - Customer ID CUST007"
echo "==================================="
echo ""

echo "Step 1: Customer Setup"
echo "Sending CUST007 to customer-identification agent..."
customer_response=$(curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: mem-test-final" \
  -d '{"messages":[{"role":"user","content":"CUST007"]}')

echo "Customer identification response:"
echo "$customer_response" | grep "text-delta" | head -1 | sed 's/.*"delta":"//g' | sed 's/".*//g'
echo "✅ CUST007 identification attempt complete"
echo ""

echo "Step 2: Product Lookup (Direct DB Query)"
echo "Should show CUST007's vending machine SVM-180A"
response=$(curl -s -X POST "http://localhost/api/agents/repair-agent/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: mem-test-final" \
  -d '{"messages":[{"role":"user","content":"Show me my products"}]}')

if echo "$response" | grep -q -i "svm-180a\|スナック\|vending\|製品"; then
    echo "✅ SUCCESS: Product lookup working - found CUST007 data"
else
    echo "❌ FAILED: Product lookup not working - no CUST007 data found"
fi

echo "Full response:"
echo "$response" | grep "text-delta" | head -3 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""
echo ""

echo "Step 3: Repair History (Direct DB Query)"
echo "Should show CUST007's repair records"
response2=$(curl -s -X POST "http://localhost/api/agents/repair-history-ticket/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: mem-test-final" \
  -d '{"messages":[{"role":"user","content":"What repairs have I had?"]}')

if echo "$response2" | grep -q -i "repair\|修理\|history"; then
    echo "✅ SUCCESS: Repair history working"
else
    echo "❌ FAILED: Repair history not working"
fi

echo "Response preview:"
echo "$response2" | grep "text-delta" | head -2 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""
echo ""

echo "Step 4: Scheduling (Uses CUST007 for LOGS entry)"
response3=$(curl -s -X POST "http://localhost/api/agents/repair-scheduling/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: mem-test-final" \
  -d '{"messages":[{"role":"user","content":"Schedule repair for tomorrow at 9 AM"]}')

if echo "$response3" | grep -q -i "担当者\|schedule\|予約"; then
    echo "✅ SUCCESS: Repair scheduling started"
else
    echo "❌ FAILED: Repair scheduling not working"
fi

echo "Response preview:"
echo "$response3" | grep "text-delta" | head -1 | sed 's/.*"delta":"//g' | sed 's/".*//g'
echo ""

echo "🎯 FINAL RESULTS:"
echo "- Customer ID CUST007 should be stored in session memory"
echo "- All agents should access CUST007 data from memory"
echo "- Product lookup should query 'Products' worksheet with CUST007"
echo "- Repair history should query 'repairs' worksheet with CUST007"
echo "- Scheduling should POST to 'LOGS' worksheet with CUST007 data"
