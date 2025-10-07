#!/usr/bin/env node

import { execSync } from 'child_process';
import fs from 'fs';
import { Pool } from 'pg';

async function setupAuroraDSQL() {
  console.log('🚀 Setting up Aurora DSQL connection...');

  try {
    // Generate fresh token
    console.log('🔑 Generating authentication token...');
    const token = execSync('aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1', {
      encoding: 'utf8'
    }).trim();

    // For Aurora DSQL, the token is actually a full signed URL
    // We need to extract just the authentication part or use it differently
    // Let me try using the token as-is first

    const databaseUrl = `postgresql://admin:${encodeURIComponent(token)}@5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws:5432/postgres?sslmode=require`;

    console.log('🔗 Testing connection to Aurora DSQL...');

    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: {
        rejectUnauthorized: false
      },
      connectionTimeoutMillis: 10000,
    });

    // Test connection
    const client = await pool.connect();
    console.log('✅ Connected to Aurora DSQL successfully!');

    // Test a simple query
    const result = await client.query('SELECT version()');
    console.log('📊 PostgreSQL version:', result.rows[0].version);

    client.release();
    await pool.end();

    // Update server.env
    console.log('📝 Updating server.env...');
    const envContent = fs.readFileSync('./server.env', 'utf8');
    const updatedContent = envContent.replace(
      /DATABASE_URL=.*/,
      'DATABASE_URL=' + databaseUrl
    );

    fs.writeFileSync('./server.env', updatedContent);
    console.log('✅ server.env updated with Aurora DSQL DATABASE_URL');
    console.log('🎉 Ready to run: node init-aurora-dsql.js');

  } catch (error) {
    console.error('❌ Setup failed:', error.message);

    // Provide manual instructions
    console.log('\n🔧 Manual setup:');
    console.log('1. Get token: aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1');
    console.log('2. URL encode the token result');
    console.log('3. Update server.env: DATABASE_URL=postgresql://admin:ENCODED_TOKEN@5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws:5432/postgres?sslmode=require');

    process.exit(1);
  }
}

setupAuroraDSQL();
