#!/usr/bin/env node

import pkg from '@aws-sdk/client-dsql';
const { DSQLClient, ExecuteCommand } = pkg;

async function testAuroraDSQLSDK() {
  console.log('🧪 Testing Aurora DSQL with AWS SDK...');

  try {
    const client = new DSQLClient({
      region: "ap-northeast-1",
    });

    console.log('🔗 Connecting to Aurora DSQL cluster...');

    // Test with a simple query
    const command = new ExecuteCommand({
      clusterIdentifier: "5ftgr2leaqfvsylkjb3pencbju",
      sql: "SELECT version();"
    });

    console.log('📋 Executing test query...');
    const response = await client.send(command);

    console.log('✅ Aurora DSQL SDK connection successful!');
    console.log('📊 Query result:', response.records);

    // Test table creation
    console.log('📋 Testing table creation...');
    const createCommand = new ExecuteCommand({
      clusterIdentifier: "5ftgr2leaqfvsylkjb3pencbju",
      sql: `
        CREATE TABLE IF NOT EXISTS sdk_test (
          id SERIAL PRIMARY KEY,
          message TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `
    });

    await client.send(createCommand);
    console.log('✅ Table created successfully');

    // Test data insertion
    const insertCommand = new ExecuteCommand({
      clusterIdentifier: "5ftgr2leaqfvsylkjb3pencbju",
      sql: `
        INSERT INTO sdk_test (message)
        VALUES ('Aurora DSQL SDK test successful!');
      `
    });

    await client.send(insertCommand);
    console.log('✅ Data inserted successfully');

    // Test data retrieval
    const selectCommand = new ExecuteCommand({
      clusterIdentifier: "5ftgr2leaqfvsylkjb3pencbju",
      sql: "SELECT * FROM sdk_test ORDER BY created_at DESC LIMIT 1;"
    });

    const selectResponse = await client.send(selectCommand);
    console.log('📝 Retrieved data:', selectResponse.records);

    console.log('🎉 Aurora DSQL SDK test completed successfully!');
    console.log('🔐 Aurora DSQL is working with IAM authentication and encryption!');

  } catch (error) {
    console.error('❌ Aurora DSQL SDK test failed:', error.message);

    if (error.message.includes('AccessDenied')) {
      console.log('\n🔧 IAM Permission Issue:');
      console.log('- Ensure your IAM role has dsql:DbConnectAdmin permission');
      console.log('- The role "bedrockapikey-zmax" needs DSQL permissions');
    } else if (error.message.includes('InvalidCluster')) {
      console.log('\n🔧 Cluster Issue:');
      console.log('- Verify cluster identifier: 5ftgr2leaqfvsylkjb3pencbju');
      console.log('- Ensure cluster is in ACTIVE status');
    }

    process.exit(1);
  }
}

testAuroraDSQLSDK();
