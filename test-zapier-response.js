#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Load environment variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, 'server.env') });

import { zapierMcp } from './src/integrations/zapier-mcp.js';

// Test Zapier response format
async function testZapierResponse() {
  console.log('🧪 Testing Zapier Google Sheets Tool Response\n');

  try {
    console.log('📝 Calling google_sheets_create_spreadsheet_row_at_top...');

    const result = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
      instructions: `Test row creation for LOGS worksheet`,
      "COL__DOLLAR__A": "CUST001",  // 顧客ID
      "COL__DOLLAR__B": "ファミリーマート お台場店",  // 会社名
      "COL__DOLLAR__C": "contact@fam-odaiba.jp",  // メールアドレス
      "COL__DOLLAR__D": "03-1234-5678",  // 電話番号
      "COL__DOLLAR__E": "東京都・お台場",  // 所在地
      "COL__DOLLAR__F": "",  // 製品ID
      "COL__DOLLAR__G": "",  // 製品カテゴリ
      "COL__DOLLAR__H": "コーヒーマシン CM-400F",  // 型式
      "COL__DOLLAR__I": "",  // シリアル番号
      "COL__DOLLAR__J": "",  // 保証状況
      "COL__DOLLAR__K": "REP-" + Date.now(),  // Repair ID
      "COL__DOLLAR__L": new Date().toISOString(),  // 日時
      "COL__DOLLAR__M": "抽出温度が低い",  // 問題内容
      "COL__DOLLAR__N": "SCHEDULED",  // ステータス
      "COL__DOLLAR__O": "要",  // 訪問要否
      "COL__DOLLAR__P": "中",  // 優先度
      "COL__DOLLAR__Q": "AI",  // 対応者
      "COL__DOLLAR__R": "",  // 備考
      "COL__DOLLAR__S": "田中太郎",  // Name
      "COL__DOLLAR__T": "090-1234-5678",  // phone
      "COL__DOLLAR__U": new Date().toLocaleDateString('ja-JP'),  // date
      "COL__DOLLAR__V": "コーヒーマシン CM-400F",  // machine
    });

    console.log('📊 Zapier Response:');
    console.log(JSON.stringify(result, null, 2));

    // Parse Zapier MCP response format
    if (result && result.content && result.content[0] && result.content[0].text) {
      const zapierData = JSON.parse(result.content[0].text);

      if (zapierData.results && zapierData.results[0]) {
        const rowData = zapierData.results[0];
        console.log('\n🔍 Row Data Analysis:');
        console.log(`Row Number: ${rowData.row}`);
        console.log(`Total Columns: ${Object.keys(rowData).length - 2}`); // Subtract id and row

        let populatedCount = 0;
        let nullCount = 0;
        let expectedColumns = ['COL$A', 'COL$B', 'COL$C', 'COL$D', 'COL$E', 'COL$F', 'COL$G', 'COL$H', 'COL$I', 'COL$J', 'COL$K', 'COL$L', 'COL$M', 'COL$N', 'COL$O', 'COL$P', 'COL$Q', 'COL$R', 'COL$S', 'COL$T', 'COL$U', 'COL$V'];

        console.log('\n📋 Column Analysis:');
        expectedColumns.forEach(col => {
          const value = rowData[col];
          const isNullOrEmpty = value === null || value === "" || value === undefined;

          if (isNullOrEmpty) {
            nullCount++;
            console.log(`❌ ${col}: NULL/EMPTY`);
          } else {
            populatedCount++;
            console.log(`✅ ${col}: "${value}"`);
          }
        });

        console.log(`\n📈 Summary:`);
        console.log(`✅ Populated: ${populatedCount}`);
        console.log(`❌ Null/Empty: ${nullCount}`);
        console.log(`📊 Success Rate: ${((populatedCount / expectedColumns.length) * 100).toFixed(1)}%`);

        // Check execution status
        if (zapierData.execution && zapierData.execution.status === 'SUCCESS') {
          console.log('\n✅ Zapier Execution: SUCCESS');

          if (nullCount === 0) {
            console.log('\n🎉 SUCCESS: All data saved accurately to Google Sheets!');
            console.log('📝 Confirmation: The scheduling agent and tools are now posting repair requests correctly to the worksheet.');
          } else {
            console.log('\n⚠️  WARNING: Some columns are null. Check Zapier workflow configuration.');
            console.log('📝 Note: Some intentionally empty columns (F, G, I, J, R) are expected to be null.');
          }
        } else {
          console.log(`\n❌ Zapier Execution: ${zapierData.execution?.status || 'UNKNOWN'}`);
        }
      } else {
        console.log('❌ ERROR: No results found in Zapier response');
      }
    } else {
      console.log('❌ ERROR: Unexpected response format from Zapier');
    }

  } catch (error) {
    console.error('\n💥 ERROR:', error);
    console.error('Stack:', error.stack);
  }
}

testZapierResponse().catch(console.error);
