import { bedrock } from '@ai-sdk/amazon-bedrock';

const modelsToTest = [
  'anthropic.claude-3-5-sonnet-20240620-v1:0',
  'anthropic.claude-3-haiku-20240307-v1:0',
  'anthropic.claude-3-sonnet-20240229-v1:0',
  'anthropic.claude-3-opus-20240229-v1:0'
];

async function testModel(modelId) {
  console.log(`\n🧪 Testing model: ${modelId}`);
  try {
    const model = bedrock(modelId);
    console.log(`✅ Model created successfully`);
    
    const stream = await model.streamText([{ role: 'user', content: 'Hello, test message' }]);
    console.log(`✅ Stream created successfully`);
    
    let chunkCount = 0;
    let totalChars = 0;
    
    for await (const chunk of stream.textStream) {
      if (typeof chunk === 'string' && chunk.trim()) {
        chunkCount++;
        totalChars += chunk.length;
        console.log(`📝 Chunk ${chunkCount}: ${chunk.substring(0, 50)}...`);
        if (chunkCount >= 3) break; // Limit to 3 chunks for testing
      }
    }
    
    console.log(`✅ Model ${modelId} works! Chunks: ${chunkCount}, Total chars: ${totalChars}`);
    return { success: true, chunks: chunkCount, chars: totalChars };
    
  } catch (error) {
    console.log(`❌ Model ${modelId} failed:`, error.message);
    return { success: false, error: error.message };
  }
}

async function main() {
  console.log('🚀 Testing AWS Bedrock models with current framework...\n');
  
  const results = {};
  
  for (const modelId of modelsToTest) {
    results[modelId] = await testModel(modelId);
  }
  
  console.log('\n📊 SUMMARY:');
  console.log('===========');
  
  for (const [modelId, result] of Object.entries(results)) {
    const status = result.success ? '✅ WORKING' : '❌ FAILED';
    const details = result.success ? `${result.chunks} chunks, ${result.chars} chars` : result.error;
    console.log(`${status} ${modelId}: ${details}`);
  }
  
  console.log('\n🎯 RECOMMENDATIONS:');
  const workingModels = Object.entries(results).filter(([_, result]) => result.success);
  if (workingModels.length > 0) {
    console.log('✅ These models work with your current setup:');
    workingModels.forEach(([modelId, result]) => {
      console.log(`   - ${modelId} (${result.chunks} chunks, ${result.chars} chars)`);
    });
  } else {
    console.log('❌ No Bedrock models are working. Consider using OpenAI instead.');
  }
}

main().catch(console.error);
