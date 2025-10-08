# 🎯 SOLUTION: Cross-Account Access (All in Your Account 788125169579)

Since you can only access account 788125169579, you can set up cross-account access entirely from there.

## What You Need to Do (All in Account 788125169579):

### Step 1: Create Cross-Account IAM Role
1. **Go to IAM Console** in account `788125169579`
2. **Click "Roles" → "Create role"**
3. **Select "AWS account"** → **"Another AWS account"**
4. **Account ID**: Enter `708186677065` (the Lightsail account)
5. **Click "Next: Permissions"**

### Step 2: Attach DSQL Permissions
1. **Search for and select**: `AmazonDSQLFullAccess`
2. **Click "Next: Tags"** (skip)
3. **Click "Next: Review"**
4. **Role name**: `LightsailAuroraDSQLAccess`
5. **Description**: `Allows Lightsail instance to access Aurora DSQL`
6. **Click "Create role"**

### Step 3: Get the Role ARN
After creation, note the role ARN. It will look like:
```
arn:aws:iam::788125169579:role/LightsailAuroraDSQLAccess
```

## What Someone Needs to Do in Account 708186677065:

### Update the Application Code
On the Lightsail instance, modify the Aurora DSQL connection to assume the cross-account role:

```javascript
// In your application, before creating Aurora DSQL connection:
import { STSClient, AssumeRoleCommand } from '@aws-sdk/client-sts';

const stsClient = new STSClient({ region: 'ap-northeast-1' });
const assumeRoleResponse = await stsClient.send(new AssumeRoleCommand({
  RoleArn: 'arn:aws:iam::788125169579:role/LightsailAuroraDSQLAccess',
  RoleSessionName: 'AuroraDSQLSession'
}));

// Use the temporary credentials
const tempCredentials = {
  accessKeyId: assumeRoleResponse.Credentials.AccessKeyId,
  secretAccessKey: assumeRoleResponse.Credentials.SecretAccessKey,
  sessionToken: assumeRoleResponse.Credentials.SessionToken
};

// Pass these to Aurora DSQL connection
```

## Verification:
Once the cross-account role is set up:
- ✅ Aurora DSQL connections will work from Lightsail
- ✅ Encryption remains fully active
- ✅ Metrics will populate CloudWatch
- ✅ All security features functional

This approach lets you do everything from your account (788125169579) while enabling the Lightsail instance to access the Aurora DSQL cluster securely.
