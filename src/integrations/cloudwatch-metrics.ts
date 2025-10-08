import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';

export interface AuroraDSQLMetrics {
  totalConnections: number;
  activeConnections: number;
  idleConnections: number;
  waitingClients: number;
  queriesExecuted: number;
  connectionsCreated: number;
  tokenRefreshes: number;
  circuitBreakerTrips: number;
  lastQueryTime: number;
  averageQueryTime: number;
  slowQueries: number;
  failedQueries: number;
  queryTypeBreakdown: {
    SELECT: number;
    INSERT: number;
    UPDATE: number;
    DELETE: number;
    OTHER: number;
  };
  performanceStats: {
    minQueryTime: number | null;
    maxQueryTime: number;
    p95QueryTime: number;
    queryTimeSamples: number[];
  };
}

export class CloudWatchMetricsPublisher {
  private client: CloudWatchClient;
  private namespace: string;
  private clusterIdentifier: string;

  constructor(region: string, clusterIdentifier: string, namespace = 'AWS/RDS') {
    // Explicitly use credentials from environment variables (server.env)
    const credentials = {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    };

    this.client = new CloudWatchClient({
      region,
      credentials
    });
    this.namespace = namespace;
    this.clusterIdentifier = clusterIdentifier;
  }

  /**
   * Publish Aurora DSQL metrics to CloudWatch
   */
  async publishMetrics(metrics: AuroraDSQLMetrics): Promise<void> {
    try {
      const metricData = this.buildMetricData(metrics);

      if (metricData.length === 0) {
        console.log('⚠️ No metrics to publish');
        return;
      }

      const command = new PutMetricDataCommand({
        Namespace: this.namespace,
        MetricData: metricData,
      });

      await this.client.send(command);
      console.log(`✅ Published ${metricData.length} metrics to CloudWatch`);

    } catch (error) {
      console.error('❌ Failed to publish metrics to CloudWatch:', error);
      // Don't throw - we don't want metrics publishing to break the application
    }
  }

  /**
   * Build CloudWatch metric data from Aurora DSQL metrics
   */
  private buildMetricData(metrics: AuroraDSQLMetrics): any[] {
    const dimensions = [
      {
        Name: 'DBClusterIdentifier',
        Value: this.clusterIdentifier,
      },
    ];

    const metricData = [];

    // Connection metrics
    metricData.push({
      MetricName: 'DatabaseConnections',
      Dimensions: dimensions,
      Value: metrics.totalConnections,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'ActiveConnections',
      Dimensions: dimensions,
      Value: metrics.activeConnections,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'IdleConnections',
      Dimensions: dimensions,
      Value: metrics.idleConnections,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'WaitingConnections',
      Dimensions: dimensions,
      Value: metrics.waitingClients,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    // Query metrics
    metricData.push({
      MetricName: 'QueriesExecuted',
      Dimensions: dimensions,
      Value: metrics.queriesExecuted,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'SlowQueries',
      Dimensions: dimensions,
      Value: metrics.slowQueries,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'FailedQueries',
      Dimensions: dimensions,
      Value: metrics.failedQueries,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    // Performance metrics
    if (metrics.averageQueryTime > 0) {
      metricData.push({
        MetricName: 'AverageQueryTime',
        Dimensions: dimensions,
        Value: metrics.averageQueryTime,
        Unit: 'Milliseconds',
        Timestamp: new Date(),
      });
    }

    if (metrics.lastQueryTime > 0) {
      metricData.push({
        MetricName: 'LastQueryTime',
        Dimensions: dimensions,
        Value: metrics.lastQueryTime,
        Unit: 'Milliseconds',
        Timestamp: new Date(),
      });
    }

    if (metrics.performanceStats.maxQueryTime > 0) {
      metricData.push({
        MetricName: 'MaxQueryTime',
        Dimensions: dimensions,
        Value: metrics.performanceStats.maxQueryTime,
        Unit: 'Milliseconds',
        Timestamp: new Date(),
      });
    }

    if (metrics.performanceStats.p95QueryTime > 0) {
      metricData.push({
        MetricName: 'P95QueryTime',
        Dimensions: dimensions,
        Value: metrics.performanceStats.p95QueryTime,
        Unit: 'Milliseconds',
        Timestamp: new Date(),
      });
    }

    // Query type breakdown
    Object.entries(metrics.queryTypeBreakdown).forEach(([queryType, count]) => {
      if (count > 0) {
        metricData.push({
          MetricName: `${queryType}Queries`,
          Dimensions: dimensions,
          Value: count,
          Unit: 'Count',
          Timestamp: new Date(),
        });
      }
    });

    // Connection management metrics
    metricData.push({
      MetricName: 'ConnectionsCreated',
      Dimensions: dimensions,
      Value: metrics.connectionsCreated,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'TokenRefreshes',
      Dimensions: dimensions,
      Value: metrics.tokenRefreshes,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    metricData.push({
      MetricName: 'CircuitBreakerTrips',
      Dimensions: dimensions,
      Value: metrics.circuitBreakerTrips,
      Unit: 'Count',
      Timestamp: new Date(),
    });

    return metricData;
  }

  /**
   * Close the CloudWatch client
   */
  async close(): Promise<void> {
    // CloudWatch client doesn't need explicit closing
    console.log('🔌 CloudWatch metrics publisher closed');
  }
}
