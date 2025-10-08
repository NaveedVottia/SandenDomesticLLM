#!/usr/bin/env node

/**
 * Debug cross-account role assumption
 */

import { STSClient, AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';

async function debugRoleAssumption() {
  console.log('🔍 Debugging Cross-Account Role Assumption');
  console.log('=' .repeat(50));

  try {
    // Check current identity
    console.log('1️⃣ Current Identity:');
    const stsClient = new STSClient({
      region: 'ap-northeast-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      }
    });

    const identity = await stsClient.send(new GetCallerIdentityCommand({}));
    console.log(`   Account: ${identity.Account}`);
    console.log(`   User ARN: ${identity.Arn}`);
    console.log('');

    // Try to assume the role
    console.log('2️⃣ Attempting Role Assumption:');
    const roleArn = 'arn:aws:iam::788125169579:role/LightsailAuroraDSQLAccess';
    console.log(`   Role ARN: ${roleArn}`);

    try {
      const assumeRoleResponse = await stsClient.send(new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: 'AuroraDSQLTest'
      }));

      console.log('   ✅ Role assumption SUCCESSFUL!');
      console.log(`   Assumed Role ARN: ${assumeRoleResponse.AssumedRoleUser?.Arn}`);
      const sessionToken = assumeRoleResponse.Credentials?.SessionToken;
      const accessKeyId = assumeRoleResponse.Credentials?.AccessKeyId;
      console.log(`   Session Token Length: ${sessionToken ? sessionToken.length : 'N/A'}`);
      console.log(`   Access Key ID: ${accessKeyId ? accessKeyId.substring(0, 10) + '...' : 'N/A'}`);

    } catch (assumeError) {
      console.log('   ❌ Role assumption FAILED');
      console.log(`   Error: ${assumeError.message}`);
      
      if (assumeError.message.includes('AccessDenied')) {
        console.log('   🔍 Possible causes:');
        console.log('      • Role trust policy doesn\'t allow your account');
        console.log('      • Role doesn\'t exist');
        console.log('      • Role doesn\'t have DSQL permissions');
      }
    }

  } catch (error) {
    console.log('❌ Debug failed:', error.message);
  }
}

debugRoleAssumption().catch(console.error);
