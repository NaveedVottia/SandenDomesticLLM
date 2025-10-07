# Sanden Domestic LLM Repair System Architecture

## Overview
The Sanden Domestic LLM system is a sophisticated multi-agent AI architecture designed for handling domestic appliance repair requests. The system uses a delegation-based approach with shared memory to maintain context across specialized agents.

## System Entry Point
**Main Endpoint**: `POST /api/agents/customer-identification/stream`
**Port**: 80 (production configuration)

## Core Architecture Components

### 1. Agent Network
The system consists of 4 specialized agents connected through a delegation pattern:

#### **Customer Identification Agent** (`routing-agent-customer-identification`)
**Primary Entry Point Agent**
- **Purpose**: Handles all incoming customer requests and manages initial routing
- **Model**: GPT-4o-mini (OpenAI)
- **Role**: Main orchestrator and customer verification hub

**Connected Tools:**
- **Common Tools**: `validateSession`, `getSystemInfo`, `getHelp`, `zapierAiQuery`, `searchFAQDatabase`
- **Customer Tools**: `createCustomer`, `readCustomer`, `updateCustomer`, `deleteCustomer`, `getCustomerHistory`, `identifyCustomerWithFullDetails`
- **Repair Tools**: `createRepairTool`, `updateRepairTool`, `getRepairStatusTool`, `hybridGetRepairsByCustomerIdTool`
- **Product Tools**: `getProductsByCustomerIdTool`, `hybridGetProductsByCustomerIdTool`, `checkWarrantyStatusTool`, `getStandardRepairFeesTool`, `searchRepairLogsTool`, `createProductTool`, `updateProductTool`
- **Orchestrator Tools**: `delegateTo`, `lookupCustomerFromDatabase`, `confirmAndLogRepair`
- **Custom Tools**: `directRepairHistory` (direct repair history access)

#### **Product Selection Agent** (`repair-agent-product-selection`)
**Specialized Product Management**
- **Model**: Claude 3.5 Sonnet (AWS Bedrock)
- **Purpose**: Handles product identification and warranty checking

**Connected Tools:**
- **Common Tools**: `validateSession`, `getSystemInfo`, `getHelp`, `zapierAiQuery`, `searchFAQDatabase`
- **Customer Tools**: Full CRUD operations for customer data
- **Memory Tools**: `getCustomerProfileTool`, `updateCurrentAgentTool`, `clearCustomerMemoryTool`
- **Product Tools**: Full product management and warranty operations
- **Orchestrator Tools**: `delegateTo`, `logCustomerData`

#### **Issue Analysis Agent** (`repair-qa-agent-issue-analysis`)
**Repair Diagnosis & Analysis**
- **Model**: Claude 3.5 Sonnet (AWS Bedrock)
- **Purpose**: Analyzes repair issues and provides technical diagnosis

**Connected Tools:**
- **Repair Tools**: `createRepairTool`, `readRepairTool`, `updateRepairTool`, `deleteRepairTool`, `getRepairStatusTool`, `searchRepairLogsTool`
- **Customer Tools**: Customer data access for context
- **Common Tools**: Utility functions
- **Memory Tools**: Session management and context tracking

#### **Visit Confirmation Agent** (`repair-visit-confirmation-agent`)
**Scheduling & Visit Coordination**
- **Model**: Claude 3.5 Sonnet (AWS Bedrock)
- **Purpose**: Handles repair scheduling and visit coordination

**Connected Tools:**
- **Scheduling Tools**: `googleSheetsCreateRow`, `googleCalendarEvent`
- **Customer Tools**: Customer data access
- **Product Tools**: Product information for scheduling context
- **Common Tools**: Utility functions
- **Memory Tools**: Session state management

## Detailed System Flow

### Phase 1: Customer Identification & Initial Routing
```
User Request → Customer Identification Agent
                   ↓
        [Initial Customer Verification]
                   ↓
    ┌──────────────┼──────────────┐
    ↓              ↓              ↓
Customer Found   Customer Not    Repair History
  (Continue)      Found (Create)   Request (Direct)
```

**Tools Called in Phase 1:**
1. `lookupCustomerFromDatabase` - Search existing customer records
2. `identifyCustomerWithFullDetails` - Extract customer info from conversation
3. `logCustomerData` - Log customer identification to Google Sheets
4. `delegateTo` - Route to appropriate specialized agent

**Prompt Used**: `Domestic-customer-identification` (Langfuse)

### Phase 2: Product Selection & Warranty Check
```
Customer Identified → Product Selection Agent
                        ↓
            [Product Identification]
                        ↓
    ┌───────────────────┼───────────────────┐
    ↓                   ↓                   ↓
Under Warranty      Out of Warranty      Warranty Check
 (Schedule)         (Fee Calculation)     Failed (Retry)
```

**Tools Called in Phase 2:**
1. `getProductsByCustomerIdTool` - Retrieve customer's products
2. `checkWarrantyStatusTool` - Verify warranty coverage
3. `getStandardRepairFeesTool` - Calculate repair costs
4. `updateCurrentAgentTool` - Update session state
5. `delegateTo` - Route to issue analysis

**Prompt Used**: `Domestic-repair-agent` (Langfuse)

### Phase 3: Issue Analysis & Diagnosis
```
Product Selected → Issue Analysis Agent
                    ↓
          [Technical Analysis]
                    ↓
    ┌───────────────┼───────────────┐
    ↓               ↓               ↓
Simple Issue     Complex Issue    Parts Required
 (Self-Help)     (Schedule Visit)   (Order Parts)
```

**Tools Called in Phase 3:**
1. `createRepairTool` - Create repair ticket
2. `getRepairStatusTool` - Check existing repair status
3. `searchRepairLogsTool` - Review similar issues
4. `readCustomer` - Get customer contact details
5. `delegateTo` - Route to scheduling agent

**Prompt Used**: `Domestic-repair-history-ticket` (Langfuse)

### Phase 4: Visit Scheduling & Confirmation
```
Issue Analyzed → Visit Confirmation Agent
                   ↓
        [Scheduling Logic]
                   ↓
    ┌──────────────┼──────────────┐
    ↓              ↓              ↓
Visit Scheduled   Reschedule      Cancel Repair
 (Confirm)       (New Date)       (Log Only)
```

**Tools Called in Phase 4:**
1. `googleCalendarEvent` - Create calendar appointment
2. `googleSheetsCreateRow` - Log repair in tracking sheet
3. `confirmAndLogRepair` - Final repair confirmation
4. `updateWorkflowState` - Update repair status

**Prompt Used**: `Domestic-repair-scheduling` (Langfuse)

## Tool Categories & Architecture

### Orchestrator Tools (`orchestrator-tools.ts`)
**Purpose**: Cross-agent coordination and workflow management

- **`delegateTo`**: Routes conversations between agents, maintains context
  - Sanitizes sensitive data before streaming to UI
  - Extracts structured data from agent responses
  - Handles error recovery and fallback routing

- **`lookupCustomerFromDatabase`**: Real-time customer verification
  - Searches Google Sheets "Customers" worksheet
  - Uses fuzzy matching for store names
  - Maps Japanese column names to English fields

- **`confirmAndLogRepair`**: End-to-end repair completion
  - Updates repair status in database
  - Triggers final notifications
  - Logs completion metrics

- **`logCustomerData`**: Automatic customer data logging
  - Creates rows in Google Sheets "Customers" worksheet
  - Uses standardized Japanese column schema
  - Tracks identification source and timestamp

### Customer Tools (`customer-tools.ts`)
**Database Schema Mapping:**
- 顧客ID (Customer ID)
- 会社名 (Company Name)
- メールアドレス (Email Address)
- 電話番号 (Phone Number)
- 所在地 (Location)

**Core Operations:**
- CRUD operations on customer records
- Customer identification from natural language
- Customer history aggregation
- Contact information validation

### Product Tools (`product-tools.ts`)
**Database Schema Mapping:**
- 製品ID (Product ID)
- 顧客ID (Customer ID)
- 製品カテゴリ (Product Category)
- 型式 (Model Number)
- シリアル番号 (Serial Number)
- 保証状況 (Warranty Status)

**Core Operations:**
- Product inventory management
- Warranty status verification
- Product-customer relationship management
- Repair fee calculations

### Repair Tools (`repair-tools.ts`)
**Database Schema Mapping:**
- 修理ID (Repair ID)
- 日時 (Date/Time)
- 製品ID (Product ID)
- 顧客ID (Customer ID)
- 問題内容 (Issue Description)
- ステータス (Status)
- 訪問要否 (Visit Required)
- 優先度 (Priority)
- 対応者 (Handler)

**Core Operations:**
- Repair ticket lifecycle management
- Status tracking and updates
- Issue categorization and prioritization
- Repair history analysis

### Scheduling Tools (`scheduling-tools.ts`)
**Integration Points:**
- Google Calendar API (via Zapier MCP)
- Google Sheets "Logs" worksheet
- Automated retry mechanisms
- Error handling and logging

**Core Operations:**
- Calendar event creation
- Appointment scheduling
- Availability checking
- Reminder notifications

### Memory Tools (`memory-tools.ts`)
**Shared Memory Management:**
- Customer profile persistence across agents
- Session state tracking
- Agent transition logging
- Context recovery mechanisms

### Common Tools (`common-tools.ts`)
**Utility Functions:**
- Session validation
- System information retrieval
- Help system integration
- FAQ database searching
- Zapier AI query capabilities

## Prompt Management (Langfuse Integration)

### Prompt Loading Strategy
- **Primary Source**: Langfuse prompts with version control
- **Caching**: 1-second TTL for performance
- **Fallback**: Empty string allows agent-specific defaults
- **Error Handling**: Graceful degradation when Langfuse unavailable

### Agent-Specific Prompts
1. **`Domestic-customer-identification`**: Customer identification and routing logic
2. **`Domestic-repair-agent`**: Product selection and warranty assessment
3. **`Domestic-repair-history-ticket`**: Technical issue analysis and diagnosis
4. **`Domestic-repair-scheduling`**: Visit coordination and scheduling

## Data Flow Architecture

### Shared Memory System
```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ Customer ID     │    │ Product Info     │    │ Repair Status   │
│ Store Name      │◄──►│ Warranty Status  │◄──►│ Issue Details   │
│ Contact Info    │    │ Model Numbers    │    │ Schedule Info   │
│ Session State   │    │ Technical Specs  │    │ Agent History   │
└─────────────────┘    └─────────────────┘    └─────────────────┘
       ▲                       ▲                       ▲
       │                       │                       │
       └─────── Shared Memory Instance ────────────────┘
```

### External Integrations
- **Langfuse**: Prompt management and tracing
- **AWS Bedrock**: Claude 3.5 Sonnet AI models
- **Zapier MCP**: Google Sheets & Calendar automation
- **LibSQL**: Local data persistence

### Workflow States
1. `customer-identified`
2. `product-selected`
3. `issue-analyzed`
4. `visit-scheduled`
5. `repair-logged`

## Key Architectural Patterns

### 1. Single Entry Point Design
- Customer Identification Agent serves as main orchestrator
- All user requests enter through one endpoint
- Intelligent routing based on request content

### 2. Delegation-Based Agent Communication
- `delegateTo` tool enables seamless agent transitions
- Context preservation across agent boundaries
- Streaming responses maintain conversation continuity

### 3. Shared Memory Architecture
- Mastra Memory SDK for session persistence
- Customer context maintained throughout conversation
- State tracking for workflow management

### 4. Tool Specialization Strategy
- Domain-specific tool sets per agent
- Common utilities shared across agents
- Orchestrator tools for cross-agent coordination

### 5. External Integration Layer
- Zapier MCP for Google Workspace automation
- AWS Bedrock for advanced AI capabilities
- Langfuse for prompt management and observability

## Error Handling & Resilience

### Agent-Level Error Handling
- Graceful fallback to previous agent state
- Context preservation during failures
- User-friendly error messages

### Tool-Level Resilience
- Retry mechanisms for external API calls
- Fallback data sources when primary fails
- Comprehensive error logging and tracing

### Integration Reliability
- Langfuse prompt loading with caching
- Zapier operation retry logic
- AWS Bedrock model fallback options

## Performance Considerations

### Caching Strategy
- Langfuse prompt caching (1-second TTL)
- Customer data caching in shared memory
- Tool execution result memoization

### Streaming Architecture
- Real-time response streaming
- Chunk-based data sanitization
- Memory-efficient large response handling

### Scalability Features
- Stateless agent design
- Shared memory for session continuity
- Horizontal scaling potential through delegation

## Monitoring & Observability

### Tracing Integration
- Langfuse for prompt and tool execution tracking
- Comprehensive logging across all components
- Performance metrics collection

### Health Checks
- Agent availability monitoring
- Tool connectivity validation
- External service health verification

This architecture enables a sophisticated, scalable AI-driven repair coordination system that maintains conversation context while leveraging specialized agents for different aspects of the repair workflow.
