#!/usr/bin/env node

import { Signer } from "@aws-sdk/rds-signer";
import { fromInstanceMetadata } from "@aws-sdk/credential-providers";
import dotenv from 'dotenv';

dotenv.config({ path: './server.env' });

async function generateAuroraDSQLConnectionString() {
  const clusterEndpoint = "5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws";
  const port = 5432;
  const database = "postgres";
  const region = "ap-northeast-1";

  console.log('🔑 Generating Aurora DSQL authentication token...');

  try {
    // Create RDS signer for Aurora DSQL
    const signer = new Signer({
      hostname: clusterEndpoint,
      port: port,
      username: "admin", // Aurora DSQL admin user
      credentials: fromInstanceMetadata({
        // Use EC2 instance metadata for credentials
      }),
      region: region
    });

    // Generate authentication token
    const token = await signer.getAuthToken();

    // Construct DATABASE_URL
    const databaseUrl = `postgresql://admin:${token}@${clusterEndpoint}:${port}/${database}?sslmode=require`;

    console.log('✅ Aurora DSQL connection string generated:');
    console.log('📝 DATABASE_URL=' + databaseUrl);
    console.log('');
    console.log('🔒 Copy this to your server.env file:');
    console.log('echo "DATABASE_URL=' + databaseUrl + '" >> server.env');

    return databaseUrl;

  } catch (error) {
    console.error('❌ Failed to generate authentication token:', error);
    console.log('');
    console.log('💡 Make sure:');
    console.log('   1. AWS credentials are configured (aws configure)');
    console.log('   2. You have permission to connect to Aurora DSQL');
    console.log('   3. The cluster endpoint is correct');
    process.exit(1);
  }
}

generateAuroraDSQLConnectionString();
