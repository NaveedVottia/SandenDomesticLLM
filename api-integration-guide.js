// API Integration Guide for UI Developers
// How to integrate with the Langfuse observability system

console.log("🔗 API INTEGRATION GUIDE");
console.log("========================");

// This is what the UI at demo.dev-maestra.vottia.me needs to implement

// 1. SESSION MANAGEMENT SETUP
console.log("\n1️⃣ SESSION MANAGEMENT SETUP:");
console.log(`
// In your UI application (React/Vue/Angular/etc):

// Session manager utility
class SessionManager {
  private conversationId: string | null = null;

  // Generate new conversation ID for new chats
  startNewConversation(): string {
    this.conversationId = crypto.randomUUID();
    localStorage.setItem('mastra_conversation_id', this.conversationId);
    console.log('Started new conversation:', this.conversationId);
    return this.conversationId;
  }

  // Get current conversation ID (or create new one)
  getConversationId(): string {
    if (!this.conversationId) {
      this.conversationId = localStorage.getItem('mastra_conversation_id');
      if (!this.conversationId) {
        this.conversationId = this.startNewConversation();
      }
    }
    return this.conversationId;
  }

  // End conversation (optional cleanup)
  endConversation(): void {
    this.conversationId = null;
    localStorage.removeItem('mastra_conversation_id');
  }
}

export const sessionManager = new SessionManager();
`);

// 2. API REQUEST SETUP
console.log("\n2️⃣ API REQUEST SETUP:");
console.log(`
// HTTP client utility with proper headers

async function makeApiRequest(endpoint: string, data: any) {
  const conversationId = sessionManager.getConversationId();

  const response = await fetch(\`http://your-server-domain\${endpoint}\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-conversation-id': conversationId,  // THIS IS REQUIRED
    },
    credentials: 'include',  // Important for cookies
    body: JSON.stringify(data)
  });

  return response.json();
}

// Usage example:
const result = await makeApiRequest('/api/test/stream', {
  messages: [{ role: 'user', content: 'Hello!' }]
});
`);

// 3. REACT COMPONENT EXAMPLE
console.log("\n3️⃣ REACT COMPONENT EXAMPLE:");
console.log(`
// ChatComponent.tsx
import React, { useState, useEffect } from 'react';
import { sessionManager } from './sessionManager';

function ChatComponent() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');

  // Initialize session on component mount
  useEffect(() => {
    sessionManager.startNewConversation();
  }, []);

  const sendMessage = async () => {
    const conversationId = sessionManager.getConversationId();

    try {
      const response = await fetch('http://your-server-domain/api/test/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-conversation-id': conversationId,  // REQUIRED HEADER
        },
        credentials: 'include',
        body: JSON.stringify({
          messages: [...messages, { role: 'user', content: input }]
        })
      });

      const result = await response.json();
      // Handle response...
    } catch (error) {
      console.error('API call failed:', error);
    }
  };

  return (
    <div>
      {/* Your chat UI */}
      <button onClick={sendMessage}>Send</button>
    </div>
  );
}

export default ChatComponent;
`);

// 4. VANILLA JS EXAMPLE
console.log("\n4️⃣ VANILLA JS EXAMPLE:");
console.log(`
// If you're not using a framework:

// Session management
let currentConversationId = localStorage.getItem('mastra_conversation_id');

function getOrCreateConversationId() {
  if (!currentConversationId) {
    currentConversationId = crypto.randomUUID();
    localStorage.setItem('mastra_conversation_id', currentConversationId);
    console.log('Created new conversation:', currentConversationId);
  }
  return currentConversationId;
}

// API call function
async function sendChatMessage(message) {
  const conversationId = getOrCreateConversationId();

  const response = await fetch('http://your-server-domain/api/test/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-conversation-id': conversationId,  // THIS HEADER IS ESSENTIAL
    },
    credentials: 'include',
    body: JSON.stringify({
      messages: [{ role: 'user', content: message }]
    })
  });

  return await response.json();
}

// Usage
document.getElementById('sendButton').addEventListener('click', async () => {
  const input = document.getElementById('messageInput').value;
  const result = await sendChatMessage(input);
  console.log('Response:', result);
});
`);

// 5. TROUBLESHOOTING
console.log("\n5️⃣ TROUBLESHOOTING:");
console.log(`
🔍 CHECK THESE IF TRACES STILL DON'T WORK:

1. **Browser Console** - Check for CORS errors
2. **Network Tab** - Verify 'x-conversation-id' header is sent
3. **Server Logs** - Look for session middleware messages
4. **Cookie Settings** - Ensure third-party cookies allowed for demo.dev-maestra.vottia.me

🛠️  COMMON ISSUES:

- **Missing Header**: UI sends requests without 'x-conversation-id'
- **CORS Issues**: demo.dev-maestra.vottia.me not in allowed origins
- **Cookie Blocking**: Browser blocks session cookies
- **Domain Mismatch**: API calls go to wrong server domain

🔧 QUICK FIXES:

1. **Update API base URL**: Use the correct server domain
2. **Add credentials**: fetch with { credentials: 'include' }
3. **Check CORS**: Ensure server allows demo.dev-maestra.vottia.me
4. **Browser Settings**: Allow cookies for the domain
`);

console.log("\n📋 SUMMARY:");
console.log("- Add 'x-conversation-id' header to ALL API requests");
console.log("- Use consistent conversation ID per chat session");
console.log("- Store conversation ID in localStorage");
console.log("- Include credentials for cookie support");
console.log("- Test with browser dev tools to verify headers");

