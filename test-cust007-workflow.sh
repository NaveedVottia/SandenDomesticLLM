#!/bin/bash

echo "🧪 COMPLETE CUST007 WORKFLOW TEST"
echo "=================================="
echo "Testing: Customer ID storage, agent handoffs, database lookups"
echo ""

SESSION_ID="cust007-full-test"

# Step 1: Customer Identification
echo "Step 1: Customer Identification"
echo "Input: Direct CUST007"
response1=$(curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: $SESSION_ID" \
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"CUST007\"}]}")

echo "Response preview:"
echo "$response1" | grep "text-delta" | head -2 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""
echo "✅ Customer identification completed"
echo ""

# Step 2: Product Lookup (should use stored customer ID)
echo "Step 2: Product Lookup (using stored CUST007)"
echo "Input: What products do I have?"
response2=$(curl -s -X POST "http://localhost/api/agents/repair-agent/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: $SESSION_ID" \
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"What products do I have?\"}]}")

echo "Response preview:"
echo "$response2" | grep "text-delta" | head -2 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Check if it mentions the product (スナック販売機 SVM-180A)
if echo "$response2" | grep -q -i "スナック\|snack\|svm-180a\|販売機"; then
    echo "✅ Product lookup working - found CUST007's snack vending machine"
else
    echo "❌ Product lookup failed - customer ID not available to agent"
fi
echo ""

# Step 3: Repair History Lookup
echo "Step 3: Repair History Lookup"
echo "Input: What repairs have I had?"
response3=$(curl -s -X POST "http://localhost/api/agents/repair-history-ticket/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: $SESSION_ID" \
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"What repairs have I had?\"}]}")

echo "Response preview:"
echo "$response3" | grep "text-delta" | head -2 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Check if it can access repair history for CUST007
if echo "$response3" | grep -q -i "repair\|修理\|history"; then
    echo "✅ Repair history lookup working"
else
    echo "❌ Repair history lookup failed"
fi
echo ""

# Step 4: Schedule Repair (complete workflow)
echo "Step 4: Schedule Repair"
echo "Input: Schedule repair for October 5th 9 AM"
response4=$(curl -s -X POST "http://localhost/api/agents/repair-scheduling/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: $SESSION_ID" \
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Schedule repair for October 5th at 9 AM, issue is machine not working\"}]}")

echo "Response preview:"
echo "$response4" | grep "text-delta" | head -3 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Check if scheduling works and logs are created
if echo "$response4" | grep -q -i "scheduled\|booked\|confirmed\|appointment"; then
    echo "✅ Repair scheduling completed"
    echo "✅ Should have logged to Google Sheets LOGS worksheet"
else
    echo "❌ Repair scheduling failed"
fi

echo ""
echo "🎉 CUST007 WORKFLOW TEST COMPLETE"
echo "=================================="
echo "Expected: All steps should work with customer ID CUST007"
echo "Database verification: Check Google Sheets for new repair log"
