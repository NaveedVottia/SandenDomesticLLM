# 🚨 CROSS-ACCOUNT ACCESS ISSUE DETECTED

## The Problem:
- **Lightsail Instance Account**: `708186677065`
- **Aurora DSQL Cluster Account**: `788125169579`
- **Issue**: You added IAM permission in the wrong AWS account!

## The Solution:

### Option 1: Add Permission in Aurora DSQL Account (Recommended)
1. **Switch to Aurora DSQL Account**: `788125169579`
2. **Go to IAM Console**: https://console.aws.amazon.com/iam/
3. **Create IAM Role for Cross-Account Access**:
   ```json
   {
       "Version": "2012-10-17",
       "Statement": [
           {
               "Effect": "Allow",
               "Principal": {
                   "AWS": "arn:aws:iam::708186677065:root"
               },
               "Action": "sts:AssumeRole"
           }
       ]
   }
   ```
4. **Attach DSQL Policy to the Role**:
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

### Option 2: Move Aurora DSQL to Same Account
- Create new Aurora DSQL cluster in account `708186677065`
- Migrate data from old cluster
- Update application configuration

## Verification:
After setting up cross-account access:
```bash
# Test from Lightsail instance
node test-dsql-metrics.js
```

Expected: `✅ Connection Status: SUCCESS`
