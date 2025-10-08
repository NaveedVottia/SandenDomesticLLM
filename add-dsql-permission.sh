#!/bin/bash

# Script to add Aurora DSQL permission to the Lightsail instance role
# This should be run by someone with IAM permissions (not on the Lightsail instance)

ROLE_ARN="arn:aws:iam::708186677065:role/AmazonLightsailInstanceRole"
DSQL_ARN="arn:aws:dsql:ap-northeast-1:788125169579:cluster/5ftgr2leaqfvsylkjb3pencbju"

echo "Adding Aurora DSQL permission to role: $ROLE_ARN"
echo "DSQL Cluster ARN: $DSQL_ARN"
echo ""

# This would work if you had IAM permissions, but the Lightsail instance doesn't
# aws iam attach-role-policy \
#     --role-name "AmazonLightsailInstanceRole" \
#     --policy-arn "arn:aws:iam::aws:policy/AmazonDSQLFullAccess"

echo "Since AWS CLI doesn't have IAM permissions on Lightsail instances,"
echo "please follow these manual steps in the AWS Console:"
echo ""
echo "1. Go to: https://console.aws.amazon.com/iam/"
echo "2. Click 'Roles' in the left sidebar"
echo "3. Find and click on: AmazonLightsailInstanceRole"
echo "4. Click 'Add permissions' → 'Attach policies'"
echo "5. Search for and select: 'AmazonDSQLFullAccess'"
echo "6. Click 'Attach policies'"
echo ""
echo "Alternative: Create custom inline policy with this JSON:"
echo '{'
echo '    "Version": "2012-10-17",'
echo '    "Statement": [{'
echo '        "Effect": "Allow",'
echo '        "Action": ["dsql:DbConnectAdmin"],'
echo '        "Resource": ["'"$DSQL_ARN"'"]'
echo '    }]'
echo '}'
