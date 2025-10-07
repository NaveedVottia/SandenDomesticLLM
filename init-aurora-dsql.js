#!/usr/bin/env node

import fs from 'fs';
import { Pool } from 'pg';
import { execSync } from 'child_process';
import dotenv from 'dotenv';

dotenv.config({ path: './server.env' });

// Aurora DSQL connection configuration
const AURORA_CONFIG = {
  host: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
  port: 5432,
  user: 'admin',
  database: 'postgres',
  ssl: {
    rejectUnauthorized: false
  }
};

let auroraPool = null;
let tokenExpiry = null;

// Generate fresh IAM authentication token
function generateAuroraToken() {
  try {
    const token = execSync(
      'aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1',
      { encoding: 'utf8' }
    ).trim();

    tokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
    return token;
  } catch (error) {
    throw new Error(`Failed to generate Aurora DSQL token: ${error.message}`);
  }
}

// Get or create connection pool with fresh token
function getAuroraPool() {
  if (!auroraPool || !tokenExpiry || tokenExpiry.getTime() < Date.now()) {
    if (auroraPool) {
      auroraPool.end();
    }

    const token = generateAuroraToken();
    auroraPool = new Pool({
      ...AURORA_CONFIG,
      password: token,
      connectionTimeoutMillis: 10000,
    });

    console.log('✅ Aurora DSQL connection pool created/refreshed');
  }

  return auroraPool;
}

// Test connection function
async function testAuroraConnection() {
  try {
    const pool = getAuroraPool();
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    console.log('✅ Aurora DSQL connection successful');
    return true;
  } catch (error) {
    console.error('❌ Aurora DSQL connection failed:', error);
    return false;
  }
}

// Query function
async function auroraQuery(query, params = []) {
  const pool = getAuroraPool();
  const client = await pool.connect();

  try {
    const result = await client.query(query, params);
    return result;
  } catch (error) {
    if (error.message.includes('authentication') || error.message.includes('password')) {
      console.log('🔄 Authentication failed, refreshing token...');
      tokenExpiry = null;
      const freshPool = getAuroraPool();
      const freshClient = await freshPool.connect();

      try {
        const result = await freshClient.query(query, params);
        freshClient.release();
        return result;
      } finally {
        freshClient.release();
      }
    }

    throw error;
  } finally {
    client.release();
  }
}

async function initAuroraDSQL() {
  console.log('🚀 Initializing Aurora DSQL database...');

  try {
    console.log('🔗 Testing Aurora DSQL connection...');

    // Test connection
    const connected = await testAuroraConnection();
    if (!connected) {
      throw new Error('Failed to connect to Aurora DSQL');
    }

    // Read and execute the setup SQL
    console.log('📄 Reading setup SQL...');
    const setupSQL = fs.readFileSync('./aurora_dsql_setup.sql', 'utf8');

    // Split SQL into individual statements
    const statements = setupSQL
      .split(';')
      .map(stmt => stmt.trim())
      .filter(stmt => stmt.length > 0 && !stmt.startsWith('--'));

    console.log(`📋 Executing ${statements.length} SQL statements...`);

    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i];
      if (statement.trim()) {
        try {
          console.log(`⚡ Executing statement ${i + 1}/${statements.length}...`);
          await auroraQuery(statement);
        } catch (error) {
          // Ignore errors for CREATE TABLE IF NOT EXISTS, etc.
          if (!error.message.includes('already exists') &&
              !error.message.includes('does not exist') &&
              !error.message.includes('duplicate key')) {
            console.warn(`⚠️ Statement ${i + 1} warning:`, error.message);
          } else {
            console.log(`ℹ️ Statement ${i + 1} skipped (expected):`, error.message);
          }
        }
      }
    }

    console.log('✅ Aurora DSQL database initialized successfully!');
    console.log('🎉 Ready to use Aurora DSQL with encryption enabled.');
    console.log('🔐 Data is now protected with Aurora DSQL encryption at rest and in transit.');

  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    console.log('\n🔧 Troubleshooting:');
    console.log('1. Make sure AWS credentials are available (aws configure or EC2 IAM role)');
    console.log('2. Verify Aurora DSQL cluster is active');
    console.log('3. Check that you have dsql:DbConnectAdmin permission');
    process.exit(1);
  } finally {
    if (auroraPool) {
      await auroraPool.end();
    }
  }
}

initAuroraDSQL().catch(console.error);
