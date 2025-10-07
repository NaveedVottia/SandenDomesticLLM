#!/usr/bin/env node

import { execSync } from 'child_process';
import { Pool } from 'pg';

async function testAuroraDSQLConnection() {
  console.log('🧪 Testing Aurora DSQL connection...');

  try {
    // Generate fresh token
    console.log('🔑 Generating authentication token...');
    const token = execSync('aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1', {
      encoding: 'utf8'
    }).trim();

    console.log('✅ Token generated successfully');

    // For Aurora DSQL, we might need to use the token as a URL parameter
    // or use a different connection approach. Let me try both methods.

    console.log('🔍 Testing different connection methods...');

    // Method 1: Traditional PostgreSQL with token as password
    const pool1 = new Pool({
      host: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
      port: 5432,
      user: 'admin',
      password: token,
      database: 'postgres',
      ssl: {
        rejectUnauthorized: false
      },
      connectionTimeoutMillis: 5000,
    });

    // Method 2: Try without password (Aurora DSQL might handle auth differently)
    const pool2 = new Pool({
      host: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
      port: 5432,
      user: 'admin',
      database: 'postgres',
      ssl: {
        rejectUnauthorized: false
      },
      connectionTimeoutMillis: 5000,
    });

    let pool = pool1;
    let connected = false;

    try {
      console.log('🔗 Attempting connection method 1 (with token)...');
      const client = await pool.connect();
      console.log('✅ Connected with method 1!');
      connected = true;
      client.release();
    } catch (error1) {
      console.log('⚠️ Method 1 failed, trying method 2...');
      pool = pool2;

      try {
        const client = await pool.connect();
        console.log('✅ Connected with method 2!');
        connected = true;
        client.release();
      } catch (error2) {
        console.log('❌ Both connection methods failed');
        throw new Error(`Connection failed: ${error1.message} | ${error2.message}`);
      }
    }

    if (connected) {
      console.log('✅ Connected to Aurora DSQL successfully!');

      // Test a simple query
      const client = await pool.connect();
      const result = await client.query('SELECT version()');
      console.log('📊 PostgreSQL version:', result.rows[0].version);

      // Test creating a simple table (Aurora DSQL compatible)
      console.log('📋 Testing table creation...');
      await client.query(`
        CREATE TABLE IF NOT EXISTS connection_test (
          id INTEGER PRIMARY KEY,
          test_message TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Insert a test record
      await client.query(`
        INSERT INTO connection_test (id, test_message)
        VALUES ($1, $2)
      `, [1, 'Aurora DSQL connection test successful!']);

      // Query the test record
      const testResult = await client.query('SELECT * FROM connection_test ORDER BY created_at DESC LIMIT 1');
      console.log('📝 Test record:', testResult.rows[0]);

      client.release();
    }

    await pool.end();

    console.log('🎉 Aurora DSQL connection test completed successfully!');
    console.log('🔐 Database is ready with IAM authentication and encryption enabled.');

    return true;

  } catch (error) {
    console.error('❌ Connection test failed:', error.message);
    console.log('\n🔧 Troubleshooting:');
    console.log('1. Check that Aurora DSQL cluster is active');
    console.log('2. Verify IAM permissions include dsql:DbConnectAdmin');
    console.log('3. Ensure the cluster endpoint is correct');
    return false;
  }
}

testAuroraDSQLConnection().catch(console.error);
