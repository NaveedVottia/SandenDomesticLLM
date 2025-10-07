#!/bin/bash

echo "🧪 Testing Complete Sanden Repair System Workflow"
echo "=================================================="

# Test 1: Customer Identification → Repair Scheduling
echo ""
echo "📋 Test 1: Customer Identification with Repair Intent"
echo "Input: 'schedule a repair'"
curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"schedule a repair"}]}' | \
  grep -E "text-delta" | head -5 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Test 2: Repair Scheduling Agent Direct
echo ""
echo "🔧 Test 2: Repair Scheduling Agent (Listening Agent)"
echo "Input: 'DELEGATION: Customer needs repair scheduling'"
curl -s -X POST "http://localhost/api/agents/repair-scheduling/stream" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"DELEGATION: Customer needs repair scheduling. Start immediately asking for contact info and repair details."}]}' | \
  grep -E "text-delta" | head -5 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Test 3: Product Selection Agent
echo ""
echo "📦 Test 3: Product Selection Agent (Repair Agent)"
echo "Input: 'I need to repair my vending machine'"
curl -s -X POST "http://localhost/api/agents/repair-agent/stream" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"I need to repair my vending machine"}]}' | \
  grep -E "text-delta" | head -3 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

# Test 4: Issue Analysis Agent
echo ""
echo "🔍 Test 4: Issue Analysis Agent (Repair QA Agent)"
echo "Input: 'My machine is not cooling properly'"
curl -s -X POST "http://localhost/api/agents/repair-history-ticket/stream" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"My machine is not cooling properly"}]}' | \
  grep -E "text-delta" | head -3 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
echo ""

echo ""
echo "✅ Workflow Test Complete"
echo "Expected: All agents should respond in English and show proper delegation"

