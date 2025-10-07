import { bedrock } from '@ai-sdk/amazon-bedrock';

async function testBedrockAPI() {
  console.log('🔍 Testing Bedrock model API...');
  
  const model = bedrock('anthropic.claude-3-haiku-20240307-v1:0');
  console.log('✅ Model created');
  
  console.log('📋 Available methods:', Object.getOwnPropertyNames(Object.getPrototypeOf(model)).filter(name => !name.startsWith('_')));
  console.log('📋 Instance properties:', Object.keys(model));
  
  // Test different methods
  console.log('\n🧪 Testing doGenerate...');
  try {
    const result = await model.doGenerate({
      inputFormat: 'messages',
      mode: { type: 'regular' },
      prompt: [{ role: 'user', content: 'Hello' }]
    });
    console.log('✅ doGenerate works:', result.text ? result.text.substring(0, 50) : 'No text');
  } catch (error) {
    console.log('❌ doGenerate failed:', error.message);
  }
  
  console.log('\n🧪 Testing doStream...');
  try {
    const stream = await model.doStream({
      inputFormat: 'messages',
      mode: { type: 'stream' },
      prompt: [{ role: 'user', content: 'Hello' }]
    });
    console.log('✅ doStream works');
    
    let chunkCount = 0;
    for await (const chunk of stream) {
      console.log('📝 Chunk type:', chunk.type);
      if (chunk.type === 'text-delta' && chunk.textDelta) {
        chunkCount++;
        console.log('📝 Text chunk:', chunk.textDelta.substring(0, 30));
      }
      if (chunkCount >= 2) break;
    }
  } catch (error) {
    console.log('❌ doStream failed:', error.message);
  }
}

testBedrockAPI().catch(console.error);
