#!/usr/bin/env node

import https from 'https';
import http from 'http';

async function makeRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https:') ? https : http;
    const req = protocol.request(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

async function runE2ETest() {
  console.log('🚀 Starting E2E Test for UI at https://demo.dev-maestra.vottia.me/sanden-dev');

  // Test 1: Login with cust008
  console.log('\n📝 Step 1: Login with cust008');
  try {
    const loginResponse = await makeRequest('https://demo.dev-maestra.vottia.me/sanden-dev/api/test/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://demo.dev-maestra.vottia.me',
        'Referer': 'https://demo.dev-maestra.vottia.me/sanden-dev',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Login with customer ID cust008' }]
      })
    });

    console.log(`Status: ${loginResponse.status}`);
    if (loginResponse.data.includes('data:')) {
      console.log('✅ Login request sent successfully');
    } else {
      console.log('Response:', loginResponse.data.substring(0, 200));
    }

    // Wait 40 seconds for Zapier
    console.log('⏳ Waiting 40 seconds for Zapier data sync...');
    await new Promise(resolve => setTimeout(resolve, 40000));

  } catch (error) {
    console.error('❌ Login failed:', error.message);
    return;
  }

  // Test 2: Ask for repair history
  console.log('\n📝 Step 2: Ask for repair history');
  try {
    const historyResponse = await makeRequest('https://demo.dev-maestra.vottia.me/sanden-dev/api/test/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://demo.dev-maestra.vottia.me',
        'Referer': 'https://demo.dev-maestra.vottia.me/sanden-dev',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'Login with customer ID cust008' },
          { role: 'assistant', content: 'Logged in successfully' },
          { role: 'user', content: 'Can you show me my repair history?' }
        ]
      })
    });

    console.log(`Status: ${historyResponse.status}`);
    if (historyResponse.data.includes('data:')) {
      console.log('✅ Repair history request sent successfully');
    } else {
      console.log('Response:', historyResponse.data.substring(0, 200));
    }

    // Wait 40 seconds for Zapier
    console.log('⏳ Waiting 40 seconds for Zapier data sync...');
    await new Promise(resolve => setTimeout(resolve, 40000));

  } catch (error) {
    console.error('❌ Repair history request failed:', error.message);
    return;
  }

  // Test 3: Ask for product
  console.log('\n📝 Step 3: Ask for product information');
  try {
    const productResponse = await makeRequest('https://demo.dev-maestra.vottia.me/sanden-dev/api/test/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://demo.dev-maestra.vottia.me',
        'Referer': 'https://demo.dev-maestra.vottia.me/sanden-dev',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'Login with customer ID cust008' },
          { role: 'assistant', content: 'Logged in successfully' },
          { role: 'user', content: 'Can you show me my repair history?' },
          { role: 'assistant', content: 'Here is your repair history...' },
          { role: 'user', content: 'Tell me about the product I have' }
        ]
      })
    });

    console.log(`Status: ${productResponse.status}`);
    if (productResponse.data.includes('data:')) {
      console.log('✅ Product information request sent successfully');
    } else {
      console.log('Response:', productResponse.data.substring(0, 200));
    }

    // Wait 40 seconds for Zapier
    console.log('⏳ Waiting 40 seconds for Zapier data sync...');
    await new Promise(resolve => setTimeout(resolve, 40000));

  } catch (error) {
    console.error('❌ Product information request failed:', error.message);
    return;
  }

  // Test 4: Schedule repair with handyman
  console.log('\n📝 Step 4: Schedule repair with handyman for October 17th, 6pm');
  try {
    const scheduleResponse = await makeRequest('https://demo.dev-maestra.vottia.me/sanden-dev/api/test/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://demo.dev-maestra.vottia.me',
        'Referer': 'https://demo.dev-maestra.vottia.me/sanden-dev',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'Login with customer ID cust008' },
          { role: 'assistant', content: 'Logged in successfully' },
          { role: 'user', content: 'Can you show me my repair history?' },
          { role: 'assistant', content: 'Here is your repair history...' },
          { role: 'user', content: 'Tell me about the product I have' },
          { role: 'assistant', content: 'Here is information about your product...' },
          { role: 'user', content: 'Schedule a repair with a handyman for October 17th at 6pm' }
        ]
      })
    });

    console.log(`Status: ${scheduleResponse.status}`);
    if (scheduleResponse.data.includes('data:')) {
      console.log('✅ Repair scheduling request sent successfully');
    } else {
      console.log('Response:', scheduleResponse.data.substring(0, 200));
    }

  } catch (error) {
    console.error('❌ Repair scheduling request failed:', error.message);
    return;
  }

  console.log('\n🎉 E2E Test completed! Check Langfuse for traces.');
}

runE2ETest().catch(console.error);
