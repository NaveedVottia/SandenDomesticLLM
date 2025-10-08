#!/usr/bin/env node

import { auroraDSQL } from './src/integrations/aurora-dsql.ts';
import { sharedMemory } from './src/mastra/agents/sanden/customer-identification.ts';
import { safeMemorySet } from './src/mastra/tools/sanden/memory-tools.ts';

async function testSchedulingFlow() {
  console.log('🧪 Testing Scheduling Agent Flow\n');

  try {
    // Step 1: Simulate customer identification (store data in shared memory)
    console.log('📋 Step 1: Setting up customer data in shared memory');

    const customerData = {
      customerId: 'CUST001',
      storeName: 'ファミリーマート お台場店',
      email: 'contact@fam-odaiba.jp',
      phone: '03-1234-5678',
      location: '東京都・お台場'
    };

    // Store in shared memory (simulating customer identification)
    safeMemorySet("customerId", customerData.customerId);
    safeMemorySet("storeName", customerData.storeName);
    safeMemorySet("email", customerData.email);
    safeMemorySet("phone", customerData.phone);
    safeMemorySet("location", customerData.location);

    console.log('✅ Customer data stored in shared memory:', customerData);

    // Step 2: Test Aurora DSQL connection
    console.log('\n🔗 Step 2: Testing Aurora DSQL connection');
    const connectionTest = await auroraDSQL.testConnection();
    console.log('Aurora DSQL connection:', connectionTest ? '✅ Connected' : '❌ Failed');

    // Step 3: Simulate scheduling data collection
    console.log('\n📅 Step 3: Simulating collected scheduling data');
    const schedulingData = {
      contactName: '田中太郎',
      contactPhone: '090-1234-5678',
      dateTime: '2025-10-15T14:00:00',
      machine: 'コーヒーマシン CM-400F',
      issue: '抽出温度が低い'
    };

    console.log('Collected data:', schedulingData);

    // Step 4: Test confirmAndLogRepair tool directly
    console.log('\n📝 Step 4: Testing confirmAndLogRepair tool');

    const { confirmAndLogRepair } = await import('./src/mastra/tools/sanden/scheduling-tools.ts');

    const appointment = {
      dateTimeISO: schedulingData.dateTime + '.000Z',
      display: '2025年10月15日 2:00 PM'
    };

    const result = await confirmAndLogRepair.execute({
      context: {
        customerId: customerData.customerId,
        storeName: customerData.storeName,
        email: customerData.email,
        phone: customerData.phone,
        location: customerData.location,
        appointment,
        issue: schedulingData.issue,
        contactName: schedulingData.contactName,
        contactPhone: schedulingData.contactPhone,
        machineLabel: schedulingData.machine
      }
    });

    console.log('confirmAndLogRepair result:', JSON.stringify(result, null, 2));

    if (result.success) {
      console.log('\n✅ SUCCESS: Scheduling flow completed successfully!');
      console.log('📊 Check your Google Sheets LOGS worksheet and Google Calendar for the booking.');
    } else {
      console.log('\n❌ FAILED: Scheduling flow failed');
      console.log('Error:', result.message);
    }

  } catch (error) {
    console.error('\n💥 CRITICAL ERROR in scheduling flow test:', error);
    console.error(error.stack);
  }
}

// Run the test
testSchedulingFlow().catch(console.error);
