#!/usr/bin/env node

import { auroraCustomerTools } from './dist/mastra/tools/sanden/aurora-tools.js';

async function testAuroraTools() {
  console.log('🧪 Testing Aurora DSQL Tools...');

  try {
    // Test the testDatabaseConnection tool
    console.log('🔗 Testing database connection tool...');
    const testResult = await auroraCustomerTools.testDatabaseConnection.execute({
      context: { sessionId: 'test-session' }
    });

    if (testResult.success) {
      console.log('✅ Database connection tool working!');
    } else {
      console.log('❌ Database connection tool failed');
      return;
    }

    // Test customer search
    console.log('🔍 Testing customer search...');
    const searchResult = await auroraCustomerTools.searchCustomers.execute({
      context: {
        query: 'ファミリーマート',
        sessionId: 'test-session'
      }
    });

    console.log('Search result:', searchResult);

    console.log('🎉 Aurora DSQL tools test completed!');

  } catch (error) {
    console.error('❌ Aurora DSQL tools test failed:', error);
  }
}

testAuroraTools();
