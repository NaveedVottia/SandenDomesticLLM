// HTTP middleware for session and user capture in Mastra observability
import { Request, Response, NextFunction } from "express";
import { randomUUID, createHash } from "crypto";
import cookie from "cookie";

export type SessionContext = {
  sessionId: string;          // rotates per chat thread or room
  conversationId: string;     // external thread id or UI room id
  browserId: string;          // sticky anonymous id per browser
  userId?: string;            // your authenticated user id if present
  ipHash: string;             // hashed IP for privacy
  traceId: string;            // deterministic trace id for Langfuse
};

const BROWSER_COOKIE = "anon_bid";
const COOKIE_MAX_AGE = 3600 * 24 * 365; // one year

function getOrSetBrowserId(req: Request, res: Response): string {
  const parsed = cookie.parse(req.headers.cookie || "");
  if (parsed[BROWSER_COOKIE]) return parsed[BROWSER_COOKIE];

  const bid = randomUUID();
  res.setHeader(
    "Set-Cookie",
    cookie.serialize(BROWSER_COOKIE, bid, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: COOKIE_MAX_AGE
    })
  );
  return bid;
}

function hash(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

// Auto-session management for UIs that don't send conversation IDs
interface AutoSession {
  conversationId: string;
  browserId: string;
  lastActivity: number;
  ipHash: string;
}

const autoSessions = new Map<string, AutoSession>();
const SESSION_TIMEOUT = 60 * 60 * 1000; // 1 hour

function getOrCreateAutoSession(browserId: string, ip: string): string {
  const ipHash = hash(ip);
  const sessionKey = `${browserId}:${ipHash}`;

  // Clean up expired sessions
  const now = Date.now();
  for (const [key, session] of autoSessions.entries()) {
    if (now - session.lastActivity > SESSION_TIMEOUT) {
      autoSessions.delete(key);
    }
  }

  // Get existing session or create new one
  let session = autoSessions.get(sessionKey);

  if (!session) {
    // Create new auto-managed session
    const conversationId = `auto_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    session = {
      conversationId,
      browserId,
      lastActivity: now,
      ipHash
    };
    autoSessions.set(sessionKey, session);

    if (process.env.NODE_ENV === 'development') {
      console.log(`🆕 [AUTO SESSION] Created new session: ${conversationId} for browser: ${browserId.substring(0, 8)}...`);
    }
  } else {
    // Update last activity
    session.lastActivity = now;
  }

  return session.conversationId;
}

// Function to end an auto-session (call when conversation ends naturally)
export function endAutoSession(conversationId: string): void {
  // Find and remove the session
  for (const [key, session] of autoSessions.entries()) {
    if (session.conversationId === conversationId) {
      autoSessions.delete(key);
      if (process.env.NODE_ENV === 'development') {
        console.log(`🗑️ [AUTO SESSION] Ended session: ${conversationId}`);
      }
      break;
    }
  }
}

/**
 * Attach req.sessionContext with
 *  sessionId: per UI session or chat thread
 *  conversationId: caller provided or derived
 *  browserId: sticky cookie id
 *  ipHash: hashed IP for privacy
 *  traceId: deterministic from conversationId so all spans share one trace
 */
export function sessionMiddleware(req: Request, res: Response, next: NextFunction) {
  // Only log for API requests to avoid spam
  if (req.path.startsWith('/api/')) {
    console.log(`🔍 [SESSION MIDDLEWARE] Processing request: ${req.method} ${req.path}`);
    console.log(`🔍 [SESSION MIDDLEWARE] Origin: ${req.headers.origin}`);
    console.log(`🔍 [SESSION MIDDLEWARE] User-Agent: ${req.headers['user-agent']?.substring(0, 50)}...`);
  }

  const browserId = getOrSetBrowserId(req, res);
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
             req.socket.remoteAddress ||
             "0.0.0.0";
  const ipHash = hash(ip);

  if (req.path.startsWith('/api/')) {
    console.log(`🔍 [SESSION MIDDLEWARE] Browser ID: ${browserId}`);
    console.log(`🔍 [SESSION MIDDLEWARE] IP: ${ip} (hashed: ${ipHash.substring(0, 16)}...)`);
  }

  // Priority: 1. UI-provided conversation ID, 2. Auto-managed session, 3. Daily fallback
  let conversationId = req.headers["x-conversation-id"] as string ||
                      req.query.conversationId as string;

  if (!conversationId) {
    // Auto-manage sessions for UIs that don't send conversation IDs
    conversationId = getOrCreateAutoSession(browserId, ip);
  }

  if (req.path.startsWith('/api/')) {
    console.log(`🔍 [SESSION MIDDLEWARE] x-conversation-id header: ${req.headers["x-conversation-id"]}`);
    console.log(`🔍 [SESSION MIDDLEWARE] conversationId query: ${req.query.conversationId}`);
    const isAutoSession = !req.headers["x-conversation-id"] && !req.query.conversationId;
    console.log(`🔍 [SESSION MIDDLEWARE] Using ${isAutoSession ? 'AUTO' : 'MANUAL'} session: ${conversationId}`);
  }

  // sessionId can rotate within a conversation if you want, here we keep it equal to conversationId
  const sessionId = conversationId;

  // Use deterministic trace id so replays and retries do not fork new traces
  const traceId = `conv_${conversationId}`;

  // Attach user id if you have auth (placeholder for now)
  const userId = (req as any).user?.id as string | undefined;

  if (req.path.startsWith('/api/')) {
    console.log(`🔍 [SESSION MIDDLEWARE] Session ID: ${sessionId}`);
    console.log(`🔍 [SESSION MIDDLEWARE] Trace ID: ${traceId}`);
    console.log(`🔍 [SESSION MIDDLEWARE] User ID: ${userId || 'anonymous'}`);
  }

  (req as any).sessionContext = {
    sessionId,
    conversationId,
    browserId,
    userId,
    ipHash,
    traceId
  } as SessionContext;

  if (req.path.startsWith('/api/')) {
    console.log(`✅ [SESSION MIDDLEWARE] Session context attached to request`);
  }
  next();
}
