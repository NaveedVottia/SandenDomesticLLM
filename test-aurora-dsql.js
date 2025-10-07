#!/usr/bin/env node

import { execSync } from 'child_process';
import fs from 'fs';

async function testAuroraDSQLConnection() {
  console.log('🧪 Testing Aurora DSQL connection...');

  try {
    // Generate fresh token using AWS CLI
    console.log('🔑 Generating fresh authentication token...');
    const tokenOutput = execSync('aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1', {
      encoding: 'utf8'
    }).trim();

    console.log('✅ Token generated successfully');

    // For Aurora DSQL, we need to use a different approach
    // Aurora DSQL uses HTTP-based authentication, not traditional PostgreSQL
    // Let's create a connection using the AWS SDK for Aurora DSQL

    const { DSQLClient, ExecuteCommand } = await import("@aws-sdk/client-dsql");

    const client = new DSQLClient({
      region: "ap-northeast-1",
      endpoint: "https://5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws"
    });

    console.log('🔗 Attempting to connect to Aurora DSQL...');

    // Test with a simple query
    const command = new ExecuteCommand({
      clusterIdentifier: "5ftgr2leaqfvsylkjb3pencbju",
      sql: "SELECT version();"
    });

    const response = await client.send(command);
    console.log('✅ Connection successful!');
    console.log('📊 Query result:', response.records);

    // Now create the DATABASE_URL for our application
    // For Aurora DSQL, we need to use the token in a specific way
    const databaseUrl = `postgresql://admin:${encodeURIComponent(tokenOutput)}@5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws:5432/postgres?sslmode=require`;

    console.log('\n📝 Your DATABASE_URL:');
    console.log('DATABASE_URL=' + databaseUrl);

    // Update server.env
    const envContent = fs.readFileSync('./server.env', 'utf8');
    const updatedContent = envContent.replace(
      /DATABASE_URL=.*/,
      'DATABASE_URL=' + databaseUrl
    );

    fs.writeFileSync('./server.env', updatedContent);
    console.log('✅ server.env updated with new DATABASE_URL');

    return databaseUrl;

  } catch (error) {
    console.error('❌ Connection test failed:', error.message);

    // Fallback: provide manual instructions
    console.log('\n🔧 Manual DATABASE_URL setup:');
    console.log('Run this command to get a fresh token:');
    console.log('aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1');

    console.log('\nThen update server.env with:');
    console.log('DATABASE_URL=postgresql://admin:YOUR_TOKEN@5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws:5432/postgres?sslmode=require');

    process.exit(1);
  }
}

testAuroraDSQLConnection();
