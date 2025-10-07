import { Pool, PoolConfig } from 'pg';

export interface AuroraDSQLConfig {
  clusterEndpoint: string;
  region: string;
  database?: string;
  user?: string;
}

export class AuroraDSQLConnection {
  private pool: Pool | null = null;
  private config: AuroraDSQLConfig;
  private tokenExpiry: Date | null = null;

  constructor(config: AuroraDSQLConfig) {
    this.config = config;
  }

  /**
   * Generate a fresh IAM authentication token for Aurora DSQL using AWS CLI
   */
  private async generateTokenViaCLI(): Promise<string> {
    const { execSync } = await import('child_process');

    try {
      const token = execSync(
        `aws dsql generate-db-connect-admin-auth-token --hostname ${this.config.clusterEndpoint} --region ${this.config.region}`,
        { encoding: 'utf8' }
      ).trim();

      // Set token expiry (tokens are valid for 15 minutes)
      this.tokenExpiry = new Date(Date.now() + 15 * 60 * 1000);

      return token;
    } catch (error) {
      throw new Error(`Failed to generate Aurora DSQL token: ${(error as Error).message}`);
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

      const token = this.generateTokenViaCLI();

      const poolConfig: PoolConfig = {
        host: this.config.clusterEndpoint,
        port: 5432,
        user: this.config.user || 'admin',
        password: await token,
        database: this.config.database || 'postgres',
        ssl: {
          rejectUnauthorized: false, // Aurora DSQL uses self-signed certificates
        },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      };

      this.pool = new Pool(poolConfig);

      // Handle pool errors
      this.pool.on('error', (err) => {
        console.error('Aurora DSQL pool error:', err);
      });

      console.log('✅ Aurora DSQL connection pool created/refreshed');
    }

    return this.pool;
  }

  /**
   * Execute a query with automatic token refresh
   */
  async query(text: string, params?: any[]): Promise<any> {
    const pool = await this.getPool();
    const client = await pool.connect();

    try {
      const result = await client.query(text, params);
      return result;
    } catch (error) {
      // If authentication fails, try refreshing token
      if (error instanceof Error && (error.message.includes('authentication') || error.message.includes('password'))) {
        console.log('🔄 Authentication failed, refreshing token...');
        this.tokenExpiry = null; // Force token refresh
        const freshPool = await this.getPool();
        const freshClient = await freshPool.connect();

        try {
          const result = await freshClient.query(text, params);
          freshClient.release();
          return result;
        } finally {
          freshClient.release();
        }
      }

      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Execute multiple queries in a transaction
   */
  async transaction(queries: { text: string; params?: any[] }[]): Promise<any[]> {
    const pool = await this.getPool();
    const client = await pool.connect();
    const results: any[] = [];

    try {
      await client.query('BEGIN');

      for (const query of queries) {
        const result = await client.query(query.text, query.params);
        results.push(result);
      }

      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Test the connection
   */
  async testConnection(): Promise<boolean> {
    try {
      const result = await this.query('SELECT version()');
      console.log('✅ Aurora DSQL connection test successful');
      console.log('📊 PostgreSQL version:', result.rows[0].version);
      return true;
    } catch (error) {
      console.error('❌ Aurora DSQL connection test failed:', error);
      return false;
    }
  }

  /**
   * Close the connection pool
   */
  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      console.log('🔌 Aurora DSQL connection pool closed');
    }
  }
}

// Export singleton instance for Mastra
export const auroraDSQL = new AuroraDSQLConnection({
  clusterEndpoint: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
  region: 'ap-northeast-1',
  database: 'postgres',
  user: 'admin',
});

// AuroraDSQLConnection class is already exported above
