import { Pool, PoolConfig } from 'pg';
import { execSync } from 'child_process';
import { CloudWatchMetricsPublisher } from './cloudwatch-metrics.js';
import { Signer } from '@aws-sdk/rds-signer';

// Enhanced error types for better error handling
export class DatabaseError extends Error {
  constructor(
    message: string,
    public code: string,
    public originalError?: Error,
    public query?: string,
    public params?: any[]
  ) {
    super(message);
    this.name = 'DatabaseError';
  }
}

export class ConnectionError extends DatabaseError {
  constructor(message: string, originalError?: Error) {
    super(message, 'CONNECTION_ERROR', originalError);
    this.name = 'ConnectionError';
  }
}

export class AuthenticationError extends DatabaseError {
  constructor(message: string, originalError?: Error) {
    super(message, 'AUTHENTICATION_ERROR', originalError);
    this.name = 'AuthenticationError';
  }
}

export class QueryError extends DatabaseError {
  constructor(message: string, query: string, params: any[], originalError?: Error) {
    super(message, 'QUERY_ERROR', originalError, query, params);
    this.name = 'QueryError';
  }
}

export class CircuitBreakerError extends DatabaseError {
  constructor(message: string) {
    super(message, 'CIRCUIT_BREAKER_OPEN');
    this.name = 'CircuitBreakerError';
  }
}

// Enhanced logging utility
class DatabaseLogger {
  private log(level: 'info' | 'warn' | 'error', message: string, data?: any) {
    const timestamp = new Date().toISOString();
    const logEntry = {
      timestamp,
      level,
      component: 'AuroraDSQL',
      message,
      ...(data && { data })
    };

    console.log(JSON.stringify(logEntry));
  }

  info(message: string, data?: any) {
    this.log('info', message, data);
  }

  warn(message: string, data?: any) {
    this.log('warn', message, data);
  }

  error(message: string, error?: Error, data?: any) {
    const errorData = {
      ...data,
      ...(error && {
        error: {
          name: error.name,
          message: error.message,
          stack: error.stack
        }
      })
    };
    this.log('error', message, errorData);
  }
}

const logger = new DatabaseLogger();

export interface AuroraDSQLConfig {
  clusterEndpoint: string;
  region: string;
  database?: string;
  user?: string;
}

export interface ConnectionMetrics {
  totalConnections: number;
  activeConnections: number;
  idleConnections: number;
  waitingClients: number;
  totalCount: number;
  idleCount: number;
  waitingCount: number;
}

export class AuroraDSQLConnection {
  private pool: Pool | null = null;
  private config: AuroraDSQLConfig;
  private tokenExpiry: Date | null = null;
  private circuitBreakerState: 'closed' | 'open' | 'half-open' = 'closed';
  private circuitBreakerFailures = 0;
  private circuitBreakerLastFailure = 0;
  private circuitBreakerTimeout = 30000; // 30 seconds
  private circuitBreakerThreshold = 3; // Open after 3 failures
  private metricsPublisher: CloudWatchMetricsPublisher;
  private metricsPublishInterval: NodeJS.Timeout | null = null;
  private connectionMetrics = {
    queriesExecuted: 0,
    connectionsCreated: 0,
    tokenRefreshes: 0,
    circuitBreakerTrips: 0,
    lastQueryTime: 0,
    averageQueryTime: 0,
    slowQueries: 0,
    failedQueries: 0,
    queryTypeBreakdown: {
      SELECT: 0,
      INSERT: 0,
      UPDATE: 0,
      DELETE: 0,
      OTHER: 0
    },
    performanceStats: {
      minQueryTime: Infinity,
      maxQueryTime: 0,
      p95QueryTime: 0,
      queryTimeSamples: [] as number[]
    }
  };

  constructor(config: AuroraDSQLConfig) {
    this.config = config;

    // Initialize CloudWatch metrics publisher
    // Extract cluster identifier from endpoint (e.g., '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws' -> '5ftgr2leaqfvsylkjb3pencbju')
    const clusterIdentifier = config.clusterEndpoint.split('.')[0];
    this.metricsPublisher = new CloudWatchMetricsPublisher(config.region, clusterIdentifier);

    // Start periodic metrics publishing (every 5 minutes)
    this.startMetricsPublishing();
  }

  /**
   * Start periodic metrics publishing to CloudWatch
   */
  private startMetricsPublishing(): void {
    // Publish metrics every 5 minutes (300,000 ms)
    this.metricsPublishInterval = setInterval(async () => {
      try {
        const metrics = this.getMetrics();
        await this.metricsPublisher.publishMetrics(metrics);
      } catch (error) {
        console.error('Failed to publish metrics:', error);
      }
    }, 300000);

    console.log('📊 Started CloudWatch metrics publishing (every 5 minutes)');
  }

  /**
   * Stop periodic metrics publishing
   */
  private stopMetricsPublishing(): void {
    if (this.metricsPublishInterval) {
      clearInterval(this.metricsPublishInterval);
      this.metricsPublishInterval = null;
      console.log('🛑 Stopped CloudWatch metrics publishing');
    }
  }

  /**
   * Update performance metrics for query execution
   */
  private updatePerformanceMetrics(command: string, queryTime: number, success: boolean): void {
    // Update basic metrics
    this.connectionMetrics.queriesExecuted++;
    this.connectionMetrics.lastQueryTime = queryTime;

    // Update average query time
    this.connectionMetrics.averageQueryTime =
      (this.connectionMetrics.averageQueryTime * (this.connectionMetrics.queriesExecuted - 1) + queryTime) / this.connectionMetrics.queriesExecuted;

    // Track success/failure
    if (!success) {
      this.connectionMetrics.failedQueries++;
    }

    // Track slow queries (>1000ms)
    if (queryTime > 1000) {
      this.connectionMetrics.slowQueries++;
    }

    // Track query types
    const normalizedCommand = command.toUpperCase();
    if (normalizedCommand in this.connectionMetrics.queryTypeBreakdown) {
      this.connectionMetrics.queryTypeBreakdown[normalizedCommand as keyof typeof this.connectionMetrics.queryTypeBreakdown]++;
    } else {
      this.connectionMetrics.queryTypeBreakdown.OTHER++;
    }

    // Update performance statistics
    const stats = this.connectionMetrics.performanceStats;
    stats.minQueryTime = Math.min(stats.minQueryTime, queryTime);
    stats.maxQueryTime = Math.max(stats.maxQueryTime, queryTime);

    // Keep last 1000 query time samples for P95 calculation
    stats.queryTimeSamples.push(queryTime);
    if (stats.queryTimeSamples.length > 1000) {
      stats.queryTimeSamples.shift();
    }

    // Calculate P95 (95th percentile)
    if (stats.queryTimeSamples.length > 0) {
      const sortedSamples = [...stats.queryTimeSamples].sort((a, b) => a - b);
      const p95Index = Math.floor(sortedSamples.length * 0.95);
      stats.p95QueryTime = sortedSamples[p95Index];
    }
  }

  /**
   * Get performance analysis and optimization recommendations
   */
  getPerformanceAnalysis(): {
    summary: any;
    recommendations: string[];
    alerts: string[];
  } {
    const metrics = this.connectionMetrics;
    const analysis = {
      summary: {
        totalQueries: metrics.queriesExecuted,
        averageQueryTime: `${metrics.averageQueryTime.toFixed(2)}ms`,
        p95QueryTime: `${metrics.performanceStats.p95QueryTime.toFixed(2)}ms`,
        slowQueryPercentage: metrics.queriesExecuted > 0 ? ((metrics.slowQueries / metrics.queriesExecuted) * 100).toFixed(2) : '0.00',
        failureRate: metrics.queriesExecuted > 0 ? ((metrics.failedQueries / metrics.queriesExecuted) * 100).toFixed(2) : '0.00',
        queryTypeDistribution: metrics.queryTypeBreakdown
      },
      recommendations: [] as string[],
      alerts: [] as string[]
    };

    // Generate recommendations
    if (metrics.averageQueryTime > 500) {
      analysis.recommendations.push('Average query time is high. Consider adding database indexes for frequently queried columns.');
    }

    if (metrics.performanceStats.p95QueryTime > 2000) {
      analysis.recommendations.push('P95 query time is very high. Investigate slow queries and consider query optimization.');
    }

    if (metrics.slowQueries > metrics.queriesExecuted * 0.1) {
      analysis.recommendations.push('More than 10% of queries are slow. Review query patterns and add appropriate indexes.');
    }

    if (metrics.failedQueries > metrics.queriesExecuted * 0.05) {
      analysis.recommendations.push('High failure rate detected. Check database connectivity and error patterns.');
    }

    // Generate alerts
    if (metrics.averageQueryTime > 1000) {
      analysis.alerts.push('CRITICAL: Average query time exceeds 1 second!');
    }

    if (metrics.failedQueries > metrics.queriesExecuted * 0.1) {
      analysis.alerts.push('CRITICAL: More than 10% of queries are failing!');
    }

    return analysis;
  }

  /**
   * Circuit breaker implementation
   */
  private canExecute(): boolean {
    const now = Date.now();

    switch (this.circuitBreakerState) {
      case 'closed':
        return true;
      case 'open':
        if (now - this.circuitBreakerLastFailure > this.circuitBreakerTimeout) {
          this.circuitBreakerState = 'half-open';
          console.log('🔄 Circuit breaker: Half-open, testing connection...');
          return true;
        }
        return false;
      case 'half-open':
        return true;
      default:
        return false;
    }
  }

  private recordSuccess(): void {
    this.circuitBreakerFailures = 0;
    if (this.circuitBreakerState === 'half-open') {
      this.circuitBreakerState = 'closed';
      console.log('✅ Circuit breaker: Closed, connection restored');
    }
  }

  private recordFailure(): void {
    this.circuitBreakerFailures++;
    this.circuitBreakerLastFailure = Date.now();

    if (this.circuitBreakerFailures >= this.circuitBreakerThreshold) {
      this.circuitBreakerState = 'open';
      this.connectionMetrics.circuitBreakerTrips++;
      console.log('🔴 Circuit breaker: Open, too many failures');
    }
  }

  /**
   * Generate a fresh IAM authentication token for Aurora DSQL using RDS Signer
   */
  private async generateTokenViaSDK(): Promise<string> {
    try {
      logger.info('Generating new Aurora DSQL authentication token via RDS Signer', {
        clusterEndpoint: this.config.clusterEndpoint,
        region: this.config.region
      });

      // Use server.env credentials directly (they are for the Aurora DSQL account)
      const credentials: any = {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      };

      logger.info('Using server.env credentials for Aurora DSQL authentication', {
        hasAccessKey: !!credentials.accessKeyId,
        hasSecretKey: !!credentials.secretAccessKey,
        region: this.config.region
      });

      // Create RDS signer for Aurora DSQL with appropriate credentials
      const signer = new Signer({
        region: this.config.region,
        hostname: this.config.clusterEndpoint,
        port: 5432,
        username: this.config.user || 'admin',
        credentials: credentials
      });

      // Generate IAM auth token for Aurora DSQL
      const token = await signer.getAuthToken();

      // Set token expiry (tokens are valid for 15 minutes)
      this.tokenExpiry = new Date(Date.now() + 15 * 60 * 1000);
      this.connectionMetrics.tokenRefreshes++;

      logger.info('Aurora DSQL token generated successfully via RDS Signer', {
        tokenLength: token.length,
        expiresAt: this.tokenExpiry.toISOString()
      });

      return token;
    } catch (error) {
      logger.warn('RDS Signer token generation failed, trying CLI fallback', {
        error: (error as Error).message
      });

      // Fallback to CLI method if SDK fails
      return this.generateTokenViaCLI();
    }
  }


  /**
   * Generate a fresh IAM authentication token for Aurora DSQL using AWS CLI (fallback)
   */
  private async generateTokenViaCLI(): Promise<string> {
    try {
      logger.info('Generating new Aurora DSQL authentication token via CLI', {
        clusterEndpoint: this.config.clusterEndpoint,
        region: this.config.region
      });

      const token = execSync(
        `aws dsql generate-db-connect-admin-auth-token --hostname ${this.config.clusterEndpoint} --region ${this.config.region}`,
        { encoding: 'utf8' }
      ).trim();

      // Set token expiry (tokens are valid for 15 minutes)
      this.tokenExpiry = new Date(Date.now() + 15 * 60 * 1000);
      this.connectionMetrics.tokenRefreshes++;

      logger.info('Aurora DSQL token generated successfully via CLI', {
        tokenLength: token.length,
        expiresAt: this.tokenExpiry.toISOString()
      });

      return token;
    } catch (error) {
      const authError = new AuthenticationError(
        `Failed to generate Aurora DSQL authentication token: ${(error as Error).message}`,
        error as Error
      );
      this.recordFailure();
      logger.error('Token generation failed', authError, {
        clusterEndpoint: this.config.clusterEndpoint,
        region: this.config.region
      });
      throw authError;
    }
  }

  /**
   * Check if current token is expired or will expire soon
   */
  private isTokenExpired(): boolean {
    if (!this.tokenExpiry) return true;
    // Refresh token if it expires in less than 5 minutes
    return (this.tokenExpiry.getTime() - Date.now()) < (5 * 60 * 1000);
  }

  /**
   * Get or refresh the connection pool with fresh token
   */
  private async getPool(): Promise<Pool> {
    if (!this.pool || this.isTokenExpired()) {
      // Close existing pool if it exists
      if (this.pool) {
        await this.pool.end();
      }

      const token = await this.generateTokenViaSDK();

      const poolConfig: PoolConfig = {
        host: this.config.clusterEndpoint,
        port: 5432,
        user: this.config.user || 'admin',
        password: token,
        database: this.config.database || 'postgres',
        ssl: {
          rejectUnauthorized: false, // Aurora DSQL uses self-signed certificates
        },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      };

      this.pool = new Pool(poolConfig);
      this.connectionMetrics.connectionsCreated++;

      // Handle pool errors
      this.pool.on('error', (err) => {
        console.error('Aurora DSQL pool error:', err);
        this.recordFailure();
      });

      console.log('✅ Aurora DSQL connection pool created/refreshed');
    }

    return this.pool;
  }

  /**
   * Get connection pool metrics
   */
  getMetrics(): ConnectionMetrics & typeof this.connectionMetrics {
    const poolMetrics = this.pool ? {
      totalConnections: this.pool.totalCount,
      activeConnections: this.pool.totalCount - this.pool.idleCount,
      idleConnections: this.pool.idleCount,
      waitingClients: this.pool.waitingCount,
      totalCount: this.pool.totalCount,
      idleCount: this.pool.idleCount,
      waitingCount: this.pool.waitingCount,
    } : {
      totalConnections: 0,
      activeConnections: 0,
      idleConnections: 0,
      waitingClients: 0,
      totalCount: 0,
      idleCount: 0,
      waitingCount: 0,
    };

    return { ...poolMetrics, ...this.connectionMetrics };
  }

  /**
   * Execute a query with automatic token refresh and circuit breaker
   */
  async query(text: string, params?: any[]): Promise<any> {
    if (!this.canExecute()) {
      const circuitError = new CircuitBreakerError('Circuit breaker is open - database temporarily unavailable');
      logger.warn('Query blocked by circuit breaker', {
        query: text.substring(0, 100) + (text.length > 100 ? '...' : ''),
        circuitBreakerState: this.circuitBreakerState
      });
      throw circuitError;
    }

    const startTime = Date.now();
    let pool: Pool;
    let client: any;

    try {
      pool = await this.getPool();
      client = await pool.connect();

      logger.info('Executing query', {
        query: text.substring(0, 100) + (text.length > 100 ? '...' : ''),
        paramCount: params?.length || 0,
        hasClient: true
      });

      const result = await client.query(text, params);
      const queryTime = Date.now() - startTime;

      // Update comprehensive metrics
      this.updatePerformanceMetrics(result.command || 'UNKNOWN', queryTime, true);

      logger.info('Query executed successfully', {
        queryTime: `${queryTime}ms`,
        rowCount: result.rows?.length || 0,
        command: result.command,
        isSlow: queryTime > 1000
      });

      this.recordSuccess();
      return result;
    } catch (error) {
      const queryTime = Date.now() - startTime;
      this.updatePerformanceMetrics('UNKNOWN', queryTime, false);
      this.recordFailure();

      // Categorize the error
      let categorizedError: DatabaseError;

      if (error instanceof Error) {
        if (error.message.includes('authentication') || error.message.includes('password')) {
          categorizedError = new AuthenticationError(
            'Authentication failed during query execution',
            error
          );

          // Try token refresh for authentication errors
          logger.warn('Authentication failed, attempting token refresh', {
            query: text.substring(0, 50) + '...',
            queryTime: `${queryTime}ms`
          });

          try {
            // Force token refresh by calling SDK method directly
            const freshToken = await this.generateTokenViaSDK();

            // Create a temporary pool just for this retry
            const tempPool = new Pool({
              host: this.config.clusterEndpoint,
              port: 5432,
              user: this.config.user || 'admin',
              password: freshToken,
              database: this.config.database || 'postgres',
              ssl: {
                rejectUnauthorized: false, // Aurora DSQL uses self-signed certificates
              },
              max: 1, // Only need one connection for retry
              idleTimeoutMillis: 5000, // Short timeout
              connectionTimeoutMillis: 10000,
            });

            const freshClient = await tempPool.connect();

            try {
              const result = await freshClient.query(text, params);
              logger.info('Query succeeded after token refresh');
              this.recordSuccess();
              freshClient.release();
              tempPool.end(); // Clean up temporary pool
              return result;
            } finally {
              freshClient.release();
              tempPool.end(); // Clean up temporary pool
            }
          } catch (refreshError) {
            logger.error('Query failed even after token refresh', refreshError as Error, {
              originalError: error.message,
              query: text.substring(0, 50) + '...'
            });
            categorizedError = new AuthenticationError(
              'Authentication failed even after token refresh',
              refreshError as Error
            );
          }
        } else if (error.message.includes('connection') || error.message.includes('timeout')) {
          categorizedError = new ConnectionError(
            'Database connection error during query execution',
            error
          );
        } else {
          categorizedError = new QueryError(
            `Query execution failed: ${error.message}`,
            text,
            params || [],
            error
          );
        }
      } else {
        categorizedError = new QueryError(
          'Unknown error during query execution',
          text,
          params || [],
          error as Error
        );
      }

      logger.error('Query execution failed', categorizedError, {
        query: text.substring(0, 100) + (text.length > 100 ? '...' : ''),
        paramCount: params?.length || 0,
        queryTime: `${queryTime}ms`,
        errorCode: categorizedError.code
      });

      throw categorizedError;
    } finally {
      if (client) {
        try {
          client.release();
        } catch (releaseError) {
          logger.warn('Failed to release database client', releaseError as Error);
        }
      }
    }
  }

  /**
   * Execute multiple queries in a transaction
   */
  async transaction(queries: { text: string; params?: any[] }[]): Promise<any[]> {
    if (!this.canExecute()) {
      const circuitError = new CircuitBreakerError('Circuit breaker is open - database temporarily unavailable');
      logger.warn('Transaction blocked by circuit breaker', {
        queryCount: queries.length,
        circuitBreakerState: this.circuitBreakerState
      });
      throw circuitError;
    }

    const startTime = Date.now();
    const pool = await this.getPool();
    const client = await pool.connect();
    const results: any[] = [];

    try {
      logger.info('Starting transaction', { queryCount: queries.length });
      await client.query('BEGIN');

      for (let i = 0; i < queries.length; i++) {
        const query = queries[i];
        logger.info(`Executing transaction query ${i + 1}/${queries.length}`, {
          query: query.text.substring(0, 100) + (query.text.length > 100 ? '...' : ''),
          paramCount: query.params?.length || 0
        });

        const result = await client.query(query.text, query.params);
        results.push(result);
      }

      await client.query('COMMIT');
      const transactionTime = Date.now() - startTime;

      logger.info('Transaction committed successfully', {
        queryCount: queries.length,
        transactionTime: `${transactionTime}ms`
      });

      this.recordSuccess();
      return results;
    } catch (error) {
      await client.query('ROLLBACK').catch(rollbackError => {
        logger.error('Failed to rollback transaction', rollbackError as Error);
      });

      this.recordFailure();
      const transactionTime = Date.now() - startTime;

      const txError = new QueryError(
        `Transaction failed: ${(error as Error).message}`,
        `Transaction with ${queries.length} queries`,
        [],
        error as Error
      );

      logger.error('Transaction failed and rolled back', txError, {
        queryCount: queries.length,
        transactionTime: `${transactionTime}ms`,
        failedQueryIndex: results.length
      });

      throw txError;
    } finally {
      try {
        client.release();
      } catch (releaseError) {
        logger.warn('Failed to release database client after transaction', releaseError as Error);
      }
    }
  }

  /**
   * Test the connection
   */
  async testConnection(): Promise<boolean> {
    try {
      logger.info('Testing Aurora DSQL connection');
      const result = await this.query('SELECT version()');

      logger.info('Aurora DSQL connection test successful', {
        postgresqlVersion: result.rows[0].version,
        circuitBreakerState: this.circuitBreakerState,
        metrics: this.getMetrics()
      });

      console.log('✅ Aurora DSQL connection test successful');
      console.log('📊 PostgreSQL version:', result.rows[0].version);
      return true;
    } catch (error) {
      logger.error('Aurora DSQL connection test failed', error as Error, {
        circuitBreakerState: this.circuitBreakerState,
        errorCode: (error as any)?.code || 'UNKNOWN'
      });

      console.error('❌ Aurora DSQL connection test failed:', error);
      return false;
    }
  }

  /**
   * Close the connection pool
   */
  async close(): Promise<void> {
    // Stop metrics publishing
    this.stopMetricsPublishing();

    if (this.pool) {
      const metrics = this.getMetrics();
      logger.info('Closing Aurora DSQL connection pool', {
        finalMetrics: metrics
      });

      await this.pool.end();
      this.pool = null;
      console.log('🔌 Aurora DSQL connection pool closed');
    }

    // Close CloudWatch client
    await this.metricsPublisher.close();
  }

  /**
   * Reset circuit breaker (for testing/admin purposes)
   */
  resetCircuitBreaker(): void {
    this.circuitBreakerState = 'closed';
    this.circuitBreakerFailures = 0;
    console.log('🔄 Circuit breaker reset');
  }
}

// Export singleton instance for Mastra
export const auroraDSQL = new AuroraDSQLConnection({
  clusterEndpoint: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
  region: 'ap-northeast-1',
  database: 'postgres',
  user: 'admin',
});
