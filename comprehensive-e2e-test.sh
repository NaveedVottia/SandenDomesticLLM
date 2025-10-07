#!/bin/bash

echo "🧪 COMPREHENSIVE E2E SYSTEM TEST"
echo "=================================="
echo "Testing: All Agents, Memory, Tools, Zapier, Data Flow"
echo ""

# Function to test agent with tool call checking
test_agent() {
    local agent_name=$1
    local test_input=$2
    local expected_tools=$3

    echo "🔧 Testing $agent_name"
    echo "Input: '$test_input'"

    # Capture full response including tool calls
    response=$(curl -s -X POST "http://localhost/api/agents/$agent_name/stream" \
      -H "Content-Type: application/json" \
      -H "x-session-id: e2e-test-$agent_name" \
      -d "{\"messages\":[{\"role\":\"user\",\"content\":\"$test_input\"}]}")

    # Check for tool calls
    tool_calls=$(echo "$response" | grep -o '"type":"tool-call"' | wc -l)
    echo "Tool calls detected: $tool_calls"

    # Check for text responses
    text_deltas=$(echo "$response" | grep -o '"type":"text-delta"' | wc -l)
    echo "Text responses: $text_deltas"

    # Extract and display first few text deltas
    echo "Response preview:"
    echo "$response" | grep '"text-delta"' | head -3 | sed 's/.*"delta":"//g' | sed 's/".*//g' | tr -d '\n'
    echo ""

    # Check for expected tools if specified
    if [ -n "$expected_tools" ]; then
        for tool in $expected_tools; do
            if echo "$response" | grep -q "$tool"; then
                echo "✅ Expected tool '$tool' found"
            else
                echo "❌ Expected tool '$tool' NOT found"
            fi
        done
    fi

    echo "---"
    echo ""
}

# Function to test memory persistence
test_memory() {
    echo "🧠 Testing Memory Persistence"
    echo "Session ID: e2e-memory-test"

    # First interaction
    echo "Step 1: Initial customer lookup"
    curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
      -H "Content-Type: application/json" \
      -H "x-session-id: e2e-memory-test" \
      -d '{"messages":[{"role":"user","content":"I am from company ABC Corp"}]}' > /dev/null

    # Second interaction in same session
    echo "Step 2: Product inquiry in same session"
    response=$(curl -s -X POST "http://localhost/api/agents/repair-agent/stream" \
      -H "Content-Type: application/json" \
      -H "x-session-id: e2e-memory-test" \
      -d '{"messages":[{"role":"user","content":"What products do I have?"}]}')

    if echo "$response" | grep -q "ABC Corp"; then
        echo "✅ Memory working: Customer context persisted"
    else
        echo "❌ Memory failed: Customer context not found"
    fi
    echo ""
}

# Function to test Zapier/Google Sheets integration
test_zapier() {
    echo "📊 Testing Zapier/Google Sheets Integration"

    # Test logging a repair (this should trigger Zapier)
    response=$(curl -s -X POST "http://localhost/api/agents/repair-scheduling/stream" \
      -H "Content-Type: application/json" \
      -H "x-session-id: e2e-zapier-test" \
      -d '{"messages":[{"role":"user","content":"Schedule repair for customer CUST001, product Vending Machine, issue cooling problem"}]}')

    # Check for Zapier-related tool calls
    if echo "$response" | grep -q "google_sheets\|zapier"; then
        echo "✅ Zapier integration detected"
    else
        echo "❌ No Zapier integration found"
    fi

    # Check for calendar integration
    if echo "$response" | grep -q "calendar\|schedule"; then
        echo "✅ Calendar integration detected"
    else
        echo "❌ No calendar integration found"
    fi
    echo ""
}

# Function to test Aurora DSQL integration
test_aurora() {
    echo "🗄️ Testing Aurora DSQL Integration"

    # Test customer lookup
    response=$(curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
      -H "Content-Type: application/json" \
      -H "x-session-id: e2e-aurora-test" \
      -d '{"messages":[{"role":"user","content":"Find customer with email test@test.com"}]}')

    # Check for database tool calls
    if echo "$response" | grep -q "hybridGetCustomers\|lookupCustomer"; then
        echo "✅ Aurora DSQL integration working"
    else
        echo "❌ No Aurora DSQL calls detected"
    fi
    echo ""
}

# Function to test Langfuse integration
test_langfuse() {
    echo "🔄 Testing Langfuse Integration"

    # Check server logs for Langfuse activity
    if curl -s http://localhost/api/health | jq -r '.integrations.langfuse' | grep -q "connected"; then
        echo "✅ Langfuse connected"
    else
        echo "❌ Langfuse not connected"
    fi

    # Test if agents are loading Langfuse prompts
    echo "Checking agent prompt loading..."
    # This would require checking server logs, but for now just test basic functionality
    echo ""
}

echo "1️⃣ LANGFUSE & CREDENTIALS CHECK"
echo "-------------------------------"
test_langfuse

echo "2️⃣ INDIVIDUAL AGENT TESTS"
echo "------------------------"

# Test all agents
test_agent "customer-identification" "schedule a repair" "delegateTo"
test_agent "repair-agent" "I need to repair my machine" "hybridGetProductsByCustomerId"
test_agent "repair-history-ticket" "My machine stopped working" "hybridGetRepairsByCustomerId"
test_agent "repair-scheduling" "DELEGATION: Customer needs scheduling" "confirmAndLogRepair createSchedulingEntry"

echo "3️⃣ MEMORY PERSISTENCE TEST"
echo "-------------------------"
test_memory

echo "4️⃣ AURORA DSQL INTEGRATION TEST"
echo "------------------------------"
test_aurora

echo "5️⃣ ZAPIER/GOOGLE WORKSPACE TEST"
echo "------------------------------"
test_zapier

echo "6️⃣ COMPLETE WORKFLOW TEST"
echo "------------------------"

echo "🧪 End-to-End Workflow Simulation:"
echo "User: 'I need to schedule a repair'"
echo ""

# Step 1: Customer identification (should delegate to repair-scheduling)
echo "Step 1: Customer Identification Agent"
workflow_response1=$(curl -s -X POST "http://localhost/api/agents/customer-identification/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: full-workflow-test" \
  -d '{"messages":[{"role":"user","content":"I need to schedule a repair for my vending machine"}]}')

if echo "$workflow_response1" | grep -q "delegateTo\|transfer\|specialist"; then
    echo "✅ Step 1: Delegation initiated"
else
    echo "❌ Step 1: No delegation detected"
fi

# Step 2: Repair scheduling (should handle the repair booking)
echo "Step 2: Repair Scheduling Agent"
workflow_response2=$(curl -s -X POST "http://localhost/api/agents/repair-scheduling/stream" \
  -H "Content-Type: application/json" \
  -H "x-session-id: full-workflow-test" \
  -d '{"messages":[{"role":"user","content":"Please schedule repair for October 5th at 9 AM, issue is cooling failure"}]}')

if echo "$workflow_response2" | grep -q "confirmAndLogRepair\|scheduled\|booked"; then
    echo "✅ Step 2: Scheduling completed"
else
    echo "❌ Step 2: Scheduling failed"
fi

# Step 3: Check if data was logged to Google Sheets
echo "Step 3: Data Persistence Check"
echo "Note: Manual verification needed - check Google Sheets LOGS worksheet"
echo ""

echo "🎉 COMPREHENSIVE E2E TEST COMPLETE"
echo "=================================="
echo "Review results above for any failures"
