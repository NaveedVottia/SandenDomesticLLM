import { config } from "dotenv";
import { bedrock } from "@ai-sdk/amazon-bedrock";

// Load environment variables
config({ path: "./server.env" });

async function testBedrock() {
    try {
        console.log("Creating Bedrock model...");
        const model = bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0");
        console.log("Model methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(model)));
        console.log("Model has stream:", typeof model.stream);
        console.log("Model has streamText:", typeof model.streamText);
        console.log("Model has doStream:", typeof model.doStream);

        console.log("Testing doStream method...");
        const stream = await model.doStream({
            inputFormat: 'messages',
            mode: { type: 'stream' },
            messages: [{ role: "user", content: [{ text: "hello" }] }]
        });
        console.log("Stream created successfully");

        console.log("Reading stream...");
        for await (const chunk of stream) {
            console.log("Chunk:", chunk);
            break; // Just get one chunk
        }

    } catch (error) {
        console.error("Error:", error.message);
    }
}

testBedrock();
