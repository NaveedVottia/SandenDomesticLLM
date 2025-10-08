#!/bin/bash

echo "🔍 Checking Aurora DSQL IAM Permissions"
echo "======================================="

ROLE_ARN="arn:aws:iam::708186677065:role/AmazonLightsailInstanceRole"
DSQL_ARN="arn:aws:dsql:ap-northeast-1:788125169579:cluster/5ftgr2leaqfvsylkjb3pencbju"

echo "Current IAM identity:"
aws sts get-caller-identity
echo ""

echo "Testing direct DSQL token generation (bypasses instance role):"
echo "This should work if AWS credentials in server.env are correct"
aws dsql generate-db-connect-admin-auth-token \
  --hostname "5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws" \
  --region "ap-northeast-1" \
  --query "dbConnectAdminAuthToken" \
  --output text 2>/dev/null | head -c 50 && echo "..." && echo "✅ AWS CLI token generation works!" || echo "❌ AWS CLI token generation failed"

echo ""
echo "If AWS CLI works but instance connections fail, the issue is:"
echo "1. IAM permission not yet applied to the role"
echo "2. Instance needs restart for new permissions"
echo "3. Permission applied to wrong role/account"
echo ""
echo "Next steps:"
echo "1. Verify you added the permission to the correct role in IAM console"
echo "2. Restart the Lightsail instance"
echo "3. Wait 5-10 minutes for IAM propagation"
echo "4. Test again"
