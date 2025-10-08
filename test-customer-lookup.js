#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Load environment variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, 'server.env') });

async function testCustomerLookup() {
  console.log('🧪 Testing Customer Lookup Agent (Non-Streaming)\n');

  try {
    const { mastraPromise } = await import('./src/mastra/index.js');
    const mastra = await mastraPromise;
    const agent = mastra.getAgentById('customer-identification');

    if (!agent) {
      console.log('❌ Agent not found');
      return;
    }

    console.log('✅ Agent found, testing customer lookup for "cust005"...');

    const messages = [
      { role: 'user', content: 'cust005' }
    ];

    // Test with generateVNext() instead of stream to see if tool results work
    console.log('📝 Testing with generateVNext() method...');
    const result = await agent.generateVNext(messages, {
      onStep: (step) => {
        console.log('🔧 Step:', JSON.stringify(step, null, 2));
        if (step.toolCalls && step.toolCalls.length > 0) {
          console.log('🛠️ Tool calls:', JSON.stringify(step.toolCalls, null, 2));
        }
        if (step.toolResults && step.toolResults.length > 0) {
          console.log('📊 Tool results:', JSON.stringify(step.toolResults, null, 2));
        }
      }
    });

    console.log('📋 Final result:', JSON.stringify(result, null, 2));
    console.log('💬 Text response:', result.text);

  } catch (error) {
    console.error('❌ Error:', error);
    console.error('Stack:', error.stack);
  }
}

testCustomerLookup();
