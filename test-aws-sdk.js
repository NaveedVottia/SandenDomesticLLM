import { BedrockRuntimeClient, ConverseStreamCommand } from "@aws-sdk/client-bedrock-runtime";
import { config } from "dotenv";

// Load environment variables
config({ path: "./server.env" });

async function testAWSBedrock() {
    try {
        console.log("Creating AWS Bedrock client...");
        const client = new BedrockRuntimeClient({
            region: process.env.AWS_REGION || "ap-northeast-1"
        });

        console.log("Sending converse stream command...");
        const command = new ConverseStreamCommand({
            modelId: "anthropic.claude-3-5-sonnet-20240620-v1:0",
            messages: [
                {
                    role: "user",
                    content: [
                        {
                            text: "hello"
                        }
                    ]
                }
            ]
        });

        const response = await client.send(command);
        console.log("Response received");

        if (response.stream) {
            console.log("Reading stream...");
            let chunkCount = 0;
            for await (const chunk of response.stream) {
                console.log(`Chunk ${chunkCount}:`, chunk);
                chunkCount++;
                if (chunkCount > 5) break; // Get a few chunks
            }
        }

    } catch (error) {
        console.error("Error:", error.message);
        console.error("Error details:", error);
    }
}

testAWSBedrock();
