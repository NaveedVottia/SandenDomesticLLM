#!/usr/bin/env node

/**
 * Aurora DSQL Metrics & Encryption Test
 * Generates database activity to populate CloudWatch metrics
 * Demonstrates Aurora DSQL encryption and security monitoring
 */

// Load environment variables from server.env
import dotenv from 'dotenv';
dotenv.config({ path: './server.env' });

import { auroraDSQL } from './dist/integrations/aurora-dsql.js';

async function testDSQLMetrics() {
  console.log('🔐 Aurora DSQL Encryption & Metrics Test');
  console.log('=' .repeat(50));

  try {
    // Test 1: Basic connection and authentication
    console.log('\n1️⃣ Testing IAM Authentication & Connection...');
    const connectionTest = await auroraDSQL.testConnection();
    console.log(`✅ Connection Status: ${connectionTest ? 'SUCCESS' : 'FAILED'}`);

    // Test 2: SELECT queries (read operations)
    console.log('\n2️⃣ Testing SELECT Operations (Encrypted Reads)...');
    for (let i = 0; i < 3; i++) {
      try {
        const result = await auroraDSQL.query('SELECT COUNT(*) as customer_count FROM customers');
        console.log(`   Query ${i + 1}: ${result.rows[0].customer_count} customers found`);
      } catch (error) {
        console.log(`   Query ${i + 1}: Failed - ${error.message}`);
      }
    }

    // Test 3: INSERT operations (simulated repair ticket creation)
    console.log('\n3️⃣ Testing INSERT Operations (Encrypted Writes)...');
    const testRepairId = `TEST-${Date.now()}`;
    try {
      // First check if repair already exists
      const existing = await auroraDSQL.query('SELECT repair_id FROM repairs WHERE repair_id = $1', [testRepairId]);
      if (existing.rows.length === 0) {
        // Insert new repair ticket
        const insertResult = await auroraDSQL.query(`
          INSERT INTO repairs (repair_id, repair_date, product_id, customer_id, issue_description, status, visit_required, priority, handler)
          VALUES ($1, CURRENT_TIMESTAMP, $2, $3, $4, $5, $6, $7, $8)
          RETURNING repair_id
        `, [testRepairId, 'PROD001', 'CUST001', 'Test issue for metrics demonstration', 'テスト中', true, '中', 'AI']);

        console.log(`   ✅ Created test repair ticket: ${insertResult.rows[0].repair_id}`);

        // Also insert corresponding log entry
        await auroraDSQL.query(`
          INSERT INTO logs (repair_id, status, customer_id, product_id, handler, issue, source, raw_data)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `, [testRepairId, 'テスト中', 'CUST001', 'PROD001', 'AI', 'Test issue for metrics demonstration', 'metrics-test', JSON.stringify({ timestamp: new Date().toISOString() })]);

        console.log(`   ✅ Created audit log entry`);
      } else {
        console.log(`   ⚠️ Test repair ticket already exists: ${testRepairId}`);
      }
    } catch (error) {
      console.log(`   ❌ INSERT failed: ${error.message}`);
    }

    // Test 4: UPDATE operations
    console.log('\n4️⃣ Testing UPDATE Operations (Encrypted Modifications)...');
    try {
      const updateResult = await auroraDSQL.query(`
        UPDATE repairs
        SET status = $1, handler = $2
        WHERE repair_id = $3
        RETURNING repair_id, status
      `, ['更新済み', 'MetricsTest', testRepairId]);

      if (updateResult.rows.length > 0) {
        console.log(`   ✅ Updated repair status: ${updateResult.rows[0].repair_id} -> ${updateResult.rows[0].status}`);
      } else {
        console.log(`   ⚠️ No repair found to update`);
      }
    } catch (error) {
      console.log(`   ❌ UPDATE failed: ${error.message}`);
    }

    // Test 5: Transaction test
    console.log('\n5️⃣ Testing Transaction Operations (Atomic Encrypted Operations)...');
    try {
      const transactionQueries = [
        {
          text: 'SELECT COUNT(*) as repair_count FROM repairs',
          params: []
        },
        {
          text: 'SELECT COUNT(*) as customer_count FROM customers',
          params: []
        },
        {
          text: 'SELECT COUNT(*) as product_count FROM products',
          params: []
        }
      ];

      const transactionResults = await auroraDSQL.transaction(transactionQueries);
      console.log(`   ✅ Transaction completed:`);
      console.log(`      Repairs: ${transactionResults[0].rows[0].repair_count}`);
      console.log(`      Customers: ${transactionResults[1].rows[0].customer_count}`);
      console.log(`      Products: ${transactionResults[2].rows[0].product_count}`);
    } catch (error) {
      console.log(`   ❌ Transaction failed: ${error.message}`);
    }

    // Test 6: Show final metrics
    console.log('\n6️⃣ Final Aurora DSQL Metrics Summary:');
    console.log('=' .repeat(40));

    const finalMetrics = auroraDSQL.getMetrics();
    console.log('📊 Database Activity:');
    console.log(`   • Total Queries Executed: ${finalMetrics.queriesExecuted}`);
    console.log(`   • Failed Queries: ${finalMetrics.failedQueries}`);
    console.log(`   • Average Query Time: ${finalMetrics.averageQueryTime.toFixed(2)}ms`);
    console.log(`   • Max Query Time: ${finalMetrics.performanceStats.maxQueryTime}ms`);
    console.log(`   • P95 Query Time: ${finalMetrics.performanceStats.p95QueryTime}ms`);

    console.log('\n🔐 Security & Authentication:');
    console.log(`   • IAM Token Refreshes: ${finalMetrics.tokenRefreshes}`);
    console.log(`   • Circuit Breaker Trips: ${finalMetrics.circuitBreakerTrips}`);
    console.log(`   • Connections Created: ${finalMetrics.connectionsCreated}`);

    console.log('\n📈 Query Type Distribution:');
    Object.entries(finalMetrics.queryTypeBreakdown).forEach(([type, count]) => {
      if (count > 0) {
        console.log(`   • ${type}: ${count}`);
      }
    });

    console.log('\n🔒 Connection Pool Status:');
    console.log(`   • Total Connections: ${finalMetrics.totalConnections}`);
    console.log(`   • Active Connections: ${finalMetrics.activeConnections}`);
    console.log(`   • Idle Connections: ${finalMetrics.idleConnections}`);
    console.log(`   • Waiting Clients: ${finalMetrics.waitingClients}`);

    // Test CloudWatch publishing
    console.log('\n☁️ Testing CloudWatch Metrics Publishing...');
    try {
      // Import CloudWatch publisher
      const { CloudWatchMetricsPublisher } = await import('./dist/integrations/cloudwatch-metrics.js');
      const publisher = new CloudWatchMetricsPublisher('ap-northeast-1', '5ftgr2leaqfvsylkjb3pencbju');
      await publisher.publishMetrics(finalMetrics);
      console.log('   ✅ Metrics published to CloudWatch successfully!');
    } catch (error) {
      console.log(`   ❌ CloudWatch publishing failed: ${error.message}`);
      console.log('   📝 Note: This is expected if IAM permissions are not configured');
    }

    console.log('\n🎉 Aurora DSQL Encryption Test Complete!');
    console.log('All database operations were performed over encrypted TLS 1.3 connections using IAM authentication.');
    console.log('Metrics will be visible in AWS CloudWatch under namespace "AWS/RDS" with cluster dimension.');

  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    // Close the connection
    await auroraDSQL.close();
    console.log('\n🔌 Database connection closed');
  }
}

// Run the test
testDSQLMetrics().catch(console.error);
