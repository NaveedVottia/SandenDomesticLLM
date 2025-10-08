# 🔍 Aurora DSQL IAM Permission Verification Steps

## Step 1: Check IAM Role in AWS Console
1. Go to: https://console.aws.amazon.com/iam/
2. Click "Roles" in left sidebar
3. Find: `AmazonLightsailInstanceRole`
4. **CRITICAL**: Verify the account ID in the role ARN matches: `708186677065`

## Step 2: Check Attached Policies
1. Click on `AmazonLightsailInstanceRole`
2. Look at "Permissions policies" section
3. You should see either:
   - `AmazonDSQLFullAccess` policy
   - OR a custom inline policy named something like "AuroraDSQLAccess"

## Step 3: Verify Policy Content (if custom inline policy)
Click on the policy name and check it contains:
```json
{
    "Version": "2012-10-17",
    "Statement": [{
        "Effect": "Allow",
        "Action": ["dsql:DbConnectAdmin"],
        "Resource": ["arn:aws:dsql:ap-northeast-1:788125169579:cluster/5ftgr2leaqfvsylkjb3pencbju"]
    }]
}
```

## Step 4: Wait and Test
- IAM changes can take 5-15 minutes to propagate
- After confirming policy is attached, restart instance again
- Test with: `node test-dsql-metrics.js`

## Common Issues:
❌ **Wrong Account**: Policy added to role in different AWS account
❌ **Wrong Role**: Policy added to different role name
❌ **Wrong Resource**: ARN doesn't match your cluster
❌ **No Save**: Policy created but not attached to role

## Quick Verification:
Run this in AWS CLI (if you have access):
```bash
aws iam list-attached-role-policies --role-name AmazonLightsailInstanceRole
```
