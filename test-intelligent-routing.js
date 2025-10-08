#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Load environment variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, 'server.env') });

// Test the intelligent routing function
function routeToAgent(userInput) {
  const input = userInput.toLowerCase();

  // First, check for specific history/FAQ requests (higher priority)
  const historyPatterns = [
    'repair history', 'show repair history', 'repair history please', '履歴を見せて', 'check repair history',
    'history', '履歴', '過去の修理', 'previous repairs', 'repair records',
    'faq', 'よくある質問', 'question', '質問'
  ];

  if (historyPatterns.some(pattern => input.includes(pattern.toLowerCase()))) {
    console.log(`🎯 [SMART ROUTING] Detected history/FAQ keywords, routing to repair-history-ticket`);
    return 'repair-history-ticket';
  }

  // Product/inventory related keywords
  const productKeywords = [
    'product', 'inventory', 'stock', 'machine list', 'equipment', 'show products',
    '製品', '在庫', '機械一覧', '機器', '製品情報'
  ];

  if (productKeywords.some(keyword => input.includes(keyword.toLowerCase()))) {
    console.log(`🎯 [SMART ROUTING] Detected product keywords, routing to repair-agent`);
    return 'repair-agent';
  }

  // Repair/Scheduling keywords (lower priority - after history and products)
  const repairSchedulingKeywords = [
    // English scheduling/booking
    'schedule a repair', 'book a repair', 'make an appointment', 'schedule repair',
    'repair appointment', 'fix my machine', 'need technician', 'send someone',
    'tomorrow at', 'schedule for', 'book technician', 'service call',
    'schedule maintenance', 'book maintenance', 'appointment for repair',

    // Japanese scheduling/booking
    '修理予約', '修理依頼', '予約をお願い', '予約する', 'アポイントメント',
    '技術者を送って', 'メンテナンス予約', 'サービスコール', '明日', '予約を',

    // General repair intent (but not history)
    'repair', 'fix', 'schedule', 'book', 'appointment', 'handyman', 'maintenance',
    'broken', 'not working', 'not getting cold', 'not cooling', 'cold', 'cooling',
    'vending machine', 'machine', 'coffee machine', 'boiler', 'heater',
    'service call', 'technician', 'visit', 'on-site', 'inspection',

    // Japanese general repair
    '修理', '直す', '予約', 'スケジュール', '点検', 'メンテナンス',
    '壊れた', '動かない', '冷えない', '冷たい', '冷え', '冷える',
    '自動販売機', '機械', 'コーヒーマシン', 'ボイラー', 'ヒーター',
    'サービスコール', '技術者', '訪問', '現場', '点検',
    '依頼', '申し込み'
  ];

  // Check if input contains repair/scheduling keywords
  const hasRepairSchedulingKeyword = repairSchedulingKeywords.some(keyword =>
    input.includes(keyword.toLowerCase())
  );

  // Additional context checks for repair scenarios
  const hasRepairContext = (
    // Machine problems + repair intent (but not asking for history)
    (input.includes('machine') || input.includes('機械')) &&
    (input.includes('not') || input.includes('cold') || input.includes('broken') ||
     input.includes('冷え') || input.includes('壊れ')) &&
    !input.includes('history') && !input.includes('履歴')
  );

  if (hasRepairSchedulingKeyword || hasRepairContext) {
    console.log(`🎯 [SMART ROUTING] Detected repair/scheduling keywords, routing to repair-scheduling agent`);
    return 'repair-scheduling';
  }

  // General help inquiries (not specific to repair history)
  const generalHelpKeywords = ['help', 'ヘルプ'];

  if (generalHelpKeywords.some(keyword => input.includes(keyword.toLowerCase())) &&
      !input.includes('repair') && !input.includes('修理')) {
    console.log(`🎯 [SMART ROUTING] Detected general help keywords, routing to customer-identification`);
    return 'customer-identification';
  }

  // Default to customer identification for general inquiries
  console.log(`🎯 [SMART ROUTING] No specific keywords detected, routing to customer-identification`);
  return 'customer-identification';
}

// Test cases
const testCases = [
  {
    input: "i need to repair my vending machine, its not getting cold. i need someone tomorrow at 8am",
    expected: "repair-scheduling",
    description: "English repair request with scheduling"
  },
  {
    input: "自動販売機が冷えないので修理をお願いします。明日の午前8時に来てください",
    expected: "repair-scheduling",
    description: "Japanese repair request with scheduling"
  },
  {
    input: "schedule a repair for my coffee machine",
    expected: "repair-scheduling",
    description: "Direct scheduling request"
  },
  {
    input: "修理予約をお願いします",
    expected: "repair-scheduling",
    description: "Japanese scheduling request"
  },
  {
    input: "show me my repair history",
    expected: "repair-history-ticket",
    description: "History request"
  },
  {
    input: "修理履歴を見せてください",
    expected: "repair-history-ticket",
    description: "Japanese history request"
  },
  {
    input: "what products do you offer",
    expected: "repair-agent",
    description: "Product inquiry"
  },
  {
    input: "hello, I need help",
    expected: "customer-identification",
    description: "General inquiry"
  }
];

console.log('🧪 Testing Intelligent Routing Logic\n');

let passed = 0;
let failed = 0;

testCases.forEach((testCase, index) => {
  console.log(`Test ${index + 1}: ${testCase.description}`);
  console.log(`Input: "${testCase.input}"`);

  const result = routeToAgent(testCase.input);

  if (result === testCase.expected) {
    console.log(`✅ PASS: Expected "${testCase.expected}", got "${result}"`);
    passed++;
  } else {
    console.log(`❌ FAIL: Expected "${testCase.expected}", but got "${result}"`);
    failed++;
  }
  console.log('');
});

console.log('📊 Test Results:');
console.log(`✅ Passed: ${passed}`);
console.log(`❌ Failed: ${failed}`);
console.log(`📈 Success Rate: ${((passed / (passed + failed)) * 100).toFixed(1)}%`);

if (failed === 0) {
  console.log('\n🎉 ALL TESTS PASSED! Intelligent routing is working correctly.');
} else {
  console.log('\n⚠️  Some tests failed. Please review the routing logic.');
}
