#!/bin/bash

# Create IAM role for Aurora DSQL access
ROLE_NAME="LightsailAuroraDSQLRole"
ACCOUNT_ID="708186677065"
DSQL_CLUSTER_ARN="arn:aws:dsql:ap-northeast-1:788125169579:cluster/5ftgr2leaqfvsylkjb3pencbju"

echo "Creating IAM role: $ROLE_NAME"

# Create the trust policy for EC2/Lightsail
cat > trust-policy.json << 'TRUST_EOF'
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Principal": {
                "Service": "ec2.amazonaws.com"
            },
            "Action": "sts:AssumeRole"
        }
    ]
}
TRUST_EOF

# Create the IAM role
aws iam create-role \
    --role-name "$ROLE_NAME" \
    --assume-role-policy-document file://trust-policy.json \
    --description "Role for Lightsail instance to access Aurora DSQL"

# Attach the DSQL permissions policy
cat > dsql-policy.json << DSQL_EOF
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": [
                "dsql:DbConnectAdmin"
            ],
            "Resource": [
                "$DSQL_CLUSTER_ARN"
            ]
        }
    ]
}
DSQL_EOF

aws iam put-role-policy \
    --role-name "$ROLE_NAME" \
    --policy-name "AuroraDSQLAccess" \
    --policy-document file://dsql-policy.json

# Create instance profile
aws iam create-instance-profile --instance-profile-name "$ROLE_NAME-Profile"

# Add role to instance profile
aws iam add-role-to-instance-profile \
    --instance-profile-name "$ROLE_NAME-Profile" \
    --role-name "$ROLE_NAME"

echo "✅ IAM role created: $ROLE_NAME"
echo "✅ Instance profile created: $ROLE_NAME-Profile"
echo ""
echo "📋 NEXT STEPS:"
echo "1. Go to Lightsail Console: https://lightsail.aws.amazon.com/"
echo "2. Select your instance"
echo "3. Go to Networking tab"
echo "4. Attach IAM role: $ROLE_NAME-Profile"
echo "5. Restart your instance"
echo ""
echo "After attaching the role and restarting, Aurora DSQL connections will work!"

# Cleanup
rm -f trust-policy.json dsql-policy.json
