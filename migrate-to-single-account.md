# 🔄 SOLUTION: Move Aurora DSQL to Your Account (788125169579)

Since you can only use account 788125169579, let's move everything there.

## Step 1: Create New Aurora DSQL Cluster
1. **Switch to account**: `788125169579`
2. **Go to RDS Console**: https://console.aws.amazon.com/rds/
3. **Create Aurora DSQL cluster**:
   - **Engine**: Aurora DSQL  
   - **Cluster identifier**: Choose a new name
   - **Region**: ap-northeast-1
   - **Database name**: postgres
   - **Master username**: admin

## Step 2: Get New Cluster Details
After creation, note the new cluster endpoint and ARN.

## Step 3: Update Application Configuration
Update your Aurora DSQL configuration in the code:
```typescript
// In src/integrations/aurora-dsql.ts
clusterEndpoint: 'your-new-cluster-endpoint.dsql.ap-northeast-1.on.aws',
```

## Step 4: Move Lightsail Instance (Optional)
If you want everything in one account:
1. Create snapshot of current Lightsail instance
2. Launch new Lightsail instance in account 788125169579
3. Deploy your application there

## Step 5: Test
```bash
node test-dsql-metrics.js
```

## Alternative: Keep Current Setup
If you must keep the Lightsail instance in account 708186677065:

1. **In account 788125169579** (Aurora DSQL account):
   - Create IAM role with cross-account trust
   - Allow account 708186677065 to assume the role
   - Attach DSQL permissions

2. **In account 708186677065** (Lightsail account):
   - Update application to assume the cross-account role
   - Use temporary credentials for DSQL access

But moving everything to account 788125169579 is simpler!
