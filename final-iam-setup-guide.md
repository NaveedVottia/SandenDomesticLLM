# 🚀 FINAL: Aurora DSQL Cross-Account IAM Setup Guide

## 🎯 Goal: Enable Aurora DSQL access from Lightsail (account 708186677065) to your Aurora DSQL cluster (account 788125169579)

## Step-by-Step Instructions:

### 1. Go to IAM Console
- **Login to AWS Account**: `788125169579`
- **Navigate to**: https://console.aws.amazon.com/iam/
- **Click**: "Roles" in the left sidebar

### 2. Create New Role
- **Click**: "Create role" button
- **Select**: "AWS account" → "Another AWS account"
- **Account ID**: Enter `708186677065` (your Lightsail account)
- **Check**: "Require external ID" (leave unchecked for simplicity)
- **Click**: "Next: Permissions"

### 3. Attach Aurora DSQL Permissions
- **Search for**: `AmazonDSQLFullAccess`
- **Select**: The "AmazonDSQLFullAccess" policy
- **Click**: "Next: Tags"

### 4. Skip Tags
- **Click**: "Next: Review"

### 5. Create Role
- **Role name**: `LightsailAuroraDSQLAccess`
- **Role description**: `Allows Lightsail instance to access Aurora DSQL cluster`
- **Click**: "Create role"

### 6. Verify Role Creation
- **Find the new role**: `LightsailAuroraDSQLAccess`
- **Click on it** to verify:
  - Trust relationship shows account `708186677065`
  - Attached policy: `AmazonDSQLFullAccess`

## ✅ Verification Commands:

After creating the role, run these tests:

```bash
# Test 1: Check role exists
aws iam get-role --role-name LightsailAuroraDSQLAccess --query 'Role.Arn'

# Test 2: Aurora DSQL connection test
node test-dsql-metrics.js
```

## 🎉 Expected Results:

**Before role creation:**
```
❌ User is not authorized to perform: dsql:DbConnectAdmin
```

**After role creation:**
```
✅ Connection Status: SUCCESS
✅ Created test repair ticket: TEST-xxx
✅ Metrics published to CloudWatch successfully!
```

## 🔧 Troubleshooting:

If it still doesn't work:
1. **Check account numbers** - Make sure 708186677065 and 788125169579 are correct
2. **Verify role name** - Must be exactly `LightsailAuroraDSQLAccess`
3. **Check policy** - Must have `AmazonDSQLFullAccess`
4. **Wait 5 minutes** - IAM changes can take time to propagate

## 🚀 What This Enables:

- ✅ **Encrypted Aurora DSQL connections**
- ✅ **IAM authentication** (no passwords)
- ✅ **Real-time metrics** in CloudWatch
- ✅ **Complete security monitoring**
- ✅ **Cross-account access** working

**Follow these steps and Aurora DSQL will work perfectly!** 🎯
