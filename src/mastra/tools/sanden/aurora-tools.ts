import { z } from "zod";
import { createTool } from "@mastra/core/tools";
// Aurora DSQL connection using direct PostgreSQL with IAM authentication
import { Pool } from 'pg';
import { execSync } from 'child_process';

// Aurora DSQL connection configuration
const AURORA_CONFIG = {
  host: '5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws',
  port: 5432,
  user: 'admin',
  database: 'postgres',
  ssl: {
    rejectUnauthorized: false
  }
};

let auroraPool: Pool | null = null;
let tokenExpiry: Date | null = null;

// Generate fresh IAM authentication token
async function generateAuroraToken(): Promise<string> {
  try {
    const token = execSync(
      'aws dsql generate-db-connect-admin-auth-token --hostname 5ftgr2leaqfvsylkjb3pencbju.dsql.ap-northeast-1.on.aws --region ap-northeast-1',
      { encoding: 'utf8' }
    ).trim();

    tokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
    return token;
  } catch (error) {
    throw new Error(`Failed to generate Aurora DSQL token: ${(error as Error).message}`);
  }
}

// Get or create connection pool with fresh token
async function getAuroraPool(): Promise<Pool> {
  if (!auroraPool || !tokenExpiry || tokenExpiry.getTime() < Date.now()) {
    if (auroraPool) {
      auroraPool.end();
    }

    const token = await generateAuroraToken();
    auroraPool = new Pool({
      ...AURORA_CONFIG,
      password: token,
      connectionTimeoutMillis: 10000,
    });

    console.log('✅ Aurora DSQL connection pool created/refreshed');
  }

  return auroraPool;
}

// Test connection function
async function testConnection(): Promise<boolean> {
  try {
    const pool = await getAuroraPool();
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    console.log('✅ Aurora DSQL connection successful');
    return true;
  } catch (error) {
    console.error('❌ Aurora DSQL connection failed:', error);
    return false;
  }
}

// Generic query function
async function executeQuery(query: string, params: any[] = []) {
  const pool = await getAuroraPool();
  const client = await pool.connect();

  try {
    const result = await client.query(query, params);
    return result;
  } catch (error) {
    // If authentication fails, try refreshing token
    if (error instanceof Error && (error.message.includes('authentication') || error.message.includes('password'))) {
      console.log('🔄 Authentication failed, refreshing token...');
      tokenExpiry = null; // Force token refresh
      const freshPool = await getAuroraPool();
      const freshClient = await freshPool.connect();

      try {
        const result = await freshClient.query(query, params);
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

// Customer tools using Aurora DSQL
export const auroraCustomerTools = {
  // Search customers with fuzzy matching
  searchCustomers: createTool({
    id: "searchCustomers",
    description: "Search for customers in Aurora DSQL database with fuzzy matching",
    inputSchema: z.object({
      query: z.string().describe("Search query (company name, email, or phone)"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { query, sessionId } = context;
      try {
        // Fuzzy search across multiple fields
        const searchQuery = `
          SELECT customer_id, company_name, email, phone, location
          FROM customers
          WHERE company_name ILIKE $1
             OR email ILIKE $1
             OR phone ILIKE $1
             OR customer_id ILIKE $1
          ORDER BY company_name
          LIMIT 10
        `;
        const result = await executeQuery(searchQuery, [`%${query}%`]);

        if (result.rows.length > 0) {
          return {
            success: true,
            message: `${result.rows.length}件のお客様が見つかりました。`,
            data: result.rows,
          };
        } else {
          return {
            success: false,
            message: "お客様が見つかりませんでした。",
            data: [],
          };
        }
      } catch (error) {
        console.error('Customer search error:', error);
        return {
          success: false,
          message: "検索中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Get customer by ID
  getCustomerById: createTool({
    id: "getCustomerById",
    description: "Get customer details by customer ID from Aurora DSQL",
    inputSchema: z.object({
      customerId: z.string().describe("Customer ID to retrieve"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { customerId, sessionId } = context;
      try {
        const query = `
          SELECT customer_id, company_name, email, phone, location
          FROM customers
          WHERE customer_id = $1
        `;
        const result = await executeQuery(query, [customerId]);

        if (result.rows.length > 0) {
          return {
            success: true,
            message: "お客様情報を取得しました。",
            data: result.rows[0],
          };
        } else {
          return {
            success: false,
            message: "指定されたIDのお客様が見つかりませんでした。",
            data: null,
          };
        }
      } catch (error) {
        console.error('Get customer error:', error);
        return {
          success: false,
          message: "お客様情報の取得中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Get customer repair history
  getCustomerRepairHistory: createTool({
    id: "getCustomerRepairHistory",
    description: "Get repair history for a specific customer from Aurora DSQL",
    inputSchema: z.object({
      customerId: z.string().describe("Customer ID"),
      sessionId: z.string().describe("Session ID for tracking"),
      limit: z.number().optional().default(10).describe("Number of records to retrieve"),
    }),
    execute: async ({ context, writer }: { context: any; writer?: any }) => {
      const { customerId, sessionId, limit } = context;
      try {
        const query = `
          SELECT r.repair_id, r.repair_date, r.product_id, r.issue_description,
                 r.status, r.visit_required, r.priority, r.handler,
                 p.product_category, p.model, p.serial_number
          FROM repairs r
          JOIN products p ON r.product_id = p.product_id
          WHERE r.customer_id = $1
          ORDER BY r.repair_date DESC
          LIMIT $2
        `;
        const result = await executeQuery(query, [customerId, limit]);

        // Format output for display
        if (writer && result.rows.length > 0) {
          let output = `顧客ID ${customerId} の修理履歴 (最大${result.rows.length}件)\n`;
          result.rows.forEach((row: any, idx: number) => {
            output += `\n${idx + 1}. 修理ID: ${row.repair_id}\n`;
            output += `   日付: ${row.repair_date}\n`;
            output += `   製品: ${row.product_category} ${row.model}\n`;
            output += `   シリアル: ${row.serial_number}\n`;
            output += `   問題: ${row.issue_description}\n`;
            output += `   状態: ${row.status}\n`;
            output += `   優先度: ${row.priority}\n`;
            output += `   担当者: ${row.handler}`;
          });
          try { writer.write(output); } catch {}
        }

        return {
          success: true,
          message: result.rows.length > 0 ? "修理履歴を取得しました。" : "修理履歴が見つかりませんでした。",
          data: result.rows,
          count: result.rows.length,
        };
      } catch (error) {
        console.error('Get repair history error:', error);
        return {
          success: false,
          message: "修理履歴の取得中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Create new customer
  createCustomer: createTool({
    id: "createCustomer",
    description: "Create a new customer in Aurora DSQL database",
    inputSchema: z.object({
      customerId: z.string().describe("Unique customer identifier"),
      companyName: z.string().describe("Company name"),
      email: z.string().optional().describe("Email address"),
      phone: z.string().optional().describe("Phone number"),
      location: z.string().optional().describe("Location"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { customerId, companyName, email, phone, location, sessionId } = context;
      try {
        const query = `
          INSERT INTO customers (customer_id, company_name, email, phone, location)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING *
        `;
        const result = await executeQuery(query, [customerId, companyName, email, phone, location]);

        return {
          success: true,
          message: "お客様情報を登録しました。",
          data: result.rows[0],
        };
      } catch (error) {
        console.error('Create customer error:', error);
        return {
          success: false,
          message: "お客様情報の登録中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Update customer
  updateCustomer: createTool({
    id: "updateCustomer",
    description: "Update existing customer information in Aurora DSQL",
    inputSchema: z.object({
      customerId: z.string().describe("Customer ID to update"),
      updates: z.object({
        companyName: z.string().optional(),
        email: z.string().optional(),
        phone: z.string().optional(),
        location: z.string().optional(),
      }),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { customerId, updates, sessionId } = context;
      try {
        // Build dynamic update query
        const updateFields: string[] = [];
        const values: any[] = [];
        let paramIndex = 1;

        if (updates.companyName) {
          updateFields.push(`company_name = $${paramIndex++}`);
          values.push(updates.companyName);
        }
        if (updates.email) {
          updateFields.push(`email = $${paramIndex++}`);
          values.push(updates.email);
        }
        if (updates.phone) {
          updateFields.push(`phone = $${paramIndex++}`);
          values.push(updates.phone);
        }
        if (updates.location) {
          updateFields.push(`location = $${paramIndex++}`);
          values.push(updates.location);
        }

        if (updateFields.length === 0) {
          return {
            success: false,
            message: "更新するフィールドが指定されていません。",
          };
        }

        values.push(customerId); // Add customerId at the end

        const query = `
          UPDATE customers
          SET ${updateFields.join(', ')}
          WHERE customer_id = $${paramIndex}
          RETURNING *
        `;

        const result = await executeQuery(query, values);

        if (result.rows.length > 0) {
          return {
            success: true,
            message: "お客様情報を更新しました。",
            data: result.rows[0],
          };
        } else {
          return {
            success: false,
            message: "指定されたお客様が見つかりませんでした。",
          };
        }
      } catch (error) {
        console.error('Update customer error:', error);
        return {
          success: false,
          message: "お客様情報の更新中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Get products by customer
  getCustomerProducts: createTool({
    id: "getCustomerProducts",
    description: "Get all products for a specific customer from Aurora DSQL",
    inputSchema: z.object({
      customerId: z.string().describe("Customer ID"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { customerId, sessionId } = context;
      try {
        const query = `
          SELECT product_id, product_category, model, serial_number, warranty_status
          FROM products
          WHERE customer_id = $1
          ORDER BY product_category, model
        `;
        const result = await executeQuery(query, [customerId]);

        return {
          success: true,
          message: `${result.rows.length}件の製品が見つかりました。`,
          data: result.rows,
          count: result.rows.length,
        };
      } catch (error) {
        console.error('Get customer products error:', error);
        return {
          success: false,
          message: "製品情報の取得中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Create repair ticket
  createRepairTicket: createTool({
    id: "createRepairTicket",
    description: "Create a new repair ticket in Aurora DSQL",
    inputSchema: z.object({
      repairId: z.string().describe("Unique repair identifier"),
      customerId: z.string().describe("Customer ID"),
      productId: z.string().describe("Product ID"),
      issueDescription: z.string().describe("Description of the issue"),
      priority: z.enum(["高", "中", "低"]).describe("Priority level"),
      visitRequired: z.boolean().describe("Whether a visit is required"),
      handler: z.string().optional().describe("Assigned handler"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { repairId, customerId, productId, issueDescription, priority, visitRequired, handler, sessionId } = context;
      try {
        const query = `
          INSERT INTO repairs (repair_id, repair_date, product_id, customer_id, issue_description, status, visit_required, priority, handler)
          VALUES ($1, CURRENT_TIMESTAMP, $2, $3, $4, '未対応', $5, $6, $7)
          RETURNING *
        `;
        const result = await executeQuery(query, [repairId, productId, customerId, issueDescription, visitRequired, priority, handler || 'AI']);

        // Also log to logs table
        const logQuery = `
          INSERT INTO logs (repair_id, status, customer_id, product_id, handler, issue, source, raw_data)
          VALUES ($1, '未対応', $2, $3, $4, $5, 'agent', $6)
        `;
        await executeQuery(logQuery, [repairId, customerId, productId, handler || 'AI', issueDescription, JSON.stringify({ sessionId })]);

        return {
          success: true,
          message: "修理依頼を登録しました。",
          data: result.rows[0],
        };
      } catch (error) {
        console.error('Create repair ticket error:', error);
        return {
          success: false,
          message: "修理依頼の登録中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Update repair status
  updateRepairStatus: createTool({
    id: "updateRepairStatus",
    description: "Update repair ticket status in Aurora DSQL",
    inputSchema: z.object({
      repairId: z.string().describe("Repair ID to update"),
      status: z.enum(["未対応", "対応中", "解決済み"]).describe("New status"),
      handler: z.string().optional().describe("Handler updating the status"),
      notes: z.string().optional().describe("Additional notes"),
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      const { repairId, status, handler, notes, sessionId } = context;
      try {
        // Update repair status
        const updateQuery = `
          UPDATE repairs
          SET status = $1, handler = COALESCE($2, handler)
          WHERE repair_id = $3
          RETURNING *
        `;
        const updateResult = await executeQuery(updateQuery, [status, handler, repairId]);

        if (updateResult.rows.length === 0) {
          return {
            success: false,
            message: "指定された修理依頼が見つかりませんでした。",
          };
        }

        // Log the status change
        const logQuery = `
          INSERT INTO logs (repair_id, status, customer_id, product_id, handler, issue, source, raw_data)
          SELECT $1, $2, customer_id, product_id, $3, $4, 'agent', $5
          FROM repairs WHERE repair_id = $1
        `;
        await executeQuery(logQuery, [repairId, status, handler || 'AI', notes || `Status updated to ${status}`, JSON.stringify({ sessionId })]);

        return {
          success: true,
          message: `修理ステータスを"${status}"に更新しました。`,
          data: updateResult.rows[0],
        };
      } catch (error) {
        console.error('Update repair status error:', error);
        return {
          success: false,
          message: "ステータス更新中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),

  // Test database connection
  testDatabaseConnection: createTool({
    id: "testDatabaseConnection",
    description: "Test connection to Aurora DSQL database",
    inputSchema: z.object({
      sessionId: z.string().describe("Session ID for tracking"),
    }),
    execute: async ({ context }: { context: any }) => {
      try {
        const isConnected = await testConnection();
        return {
          success: isConnected,
          message: isConnected ? "Aurora DSQL データベースに正常に接続できました。" : "データベース接続に失敗しました。",
          timestamp: new Date().toISOString(),
        };
      } catch (error) {
        return {
          success: false,
          message: "データベース接続テスト中にエラーが発生しました。",
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  }),
};

// Export test function for external use
export { testConnection };
