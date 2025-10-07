#!/usr/bin/env node

import { Pool } from 'pg';
import { execSync } from 'child_process';

async function checkTables() {
  console.log('📋 Checking Aurora DSQL tables...');

  const token = execSync('aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1', {
    encoding: 'utf8'
  }).trim();

  const pool = new Pool({
    host: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
    port: 5432,
    user: 'admin',
    password: token,
    database: 'postgres',
    ssl: { rejectUnauthorized: false }
  });

  try {
    const client = await pool.connect();
    console.log('✅ Connected to Aurora DSQL');

    // Check what tables exist
    const result = await client.query('SELECT table_name FROM information_schema.tables WHERE table_schema = \'public\'');
    console.log('📊 Tables in database:', result.rows.map(r => r.table_name));

    // Try to create customers table if it doesn't exist
    if (!result.rows.some(r => r.table_name === 'customers')) {
      console.log('📝 Creating customers table...');
      await client.query(`
        CREATE TABLE customers (
          customer_id VARCHAR(20) PRIMARY KEY,
          company_name VARCHAR(100) NOT NULL,
          email VARCHAR(100),
          phone VARCHAR(20),
          location VARCHAR(100)
        )
      `);
      console.log('✅ Customers table created');
    }

    client.release();
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await pool.end();
  }
}

checkTables();
