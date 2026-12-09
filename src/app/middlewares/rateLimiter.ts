import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { redisConnection } from "../../helpers/bullMQ/redisConnection";

interface RateLimiterOptions {
  prefix: string;
  windowMs: number;
  max: number;
  message: string;
  keyGenerator?: (req: Request) => string;
}

// Atomic Redis Sliding Window Counter Lua script
// KEYS[1] = previous window key, KEYS[2] = current window key
// ARGV[1] = windowMs, ARGV[2] = elapsedMsInCurrentWindow, ARGV[3] = maxRequests
const SLIDING_WINDOW_LUA = `
local prevCount = tonumber(redis.call('GET', KEYS[1]) or '0')
local currCount = tonumber(redis.call('GET', KEYS[2]) or '0')
local windowMs = tonumber(ARGV[1])
local elapsed = tonumber(ARGV[2])
local maxReq = tonumber(ARGV[3])

local weight = (windowMs - elapsed) / windowMs
local estimated = prevCount * weight + currCount

if estimated >= maxReq then
  return { 0, math.floor(estimated), maxReq }
end

local newCurr = redis.call('INCR', KEYS[2])
if newCurr == 1 then
  redis.call('PEXPIRE', KEYS[2], windowMs * 2)
end

local newEstimated = prevCount * weight + newCurr
return { 1, math.floor(newEstimated), maxReq }
`;

// Lightweight in-memory fallback when Redis is not ready
const memoryStore = new Map<string, { count: number; expiresAt: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memoryStore.entries()) {
    if (v.expiresAt <= now) memoryStore.delete(k);
  }
}, 60_000).unref();

const checkMemorySlidingWindow = (
  baseKey: string,
  windowMs: number,
  max: number
): { allowed: boolean; count: number; resetSeconds: number } => {
  const now = Date.now();
  const currWindow = Math.floor(now / windowMs);
  const elapsed = now - currWindow * windowMs;
  const resetSeconds = Math.max(1, Math.ceil((windowMs - elapsed) / 1000));

  const prevKey = `${baseKey}:${currWindow - 1}`;
  const currKey = `${baseKey}:${currWindow}`;

  const prevEntry = memoryStore.get(prevKey);
  const prevCount =
    prevEntry && prevEntry.expiresAt > now ? prevEntry.count : 0;

  const currEntry = memoryStore.get(currKey);
  const currCount =
    currEntry && currEntry.expiresAt > now ? currEntry.count : 0;

  const weight = (windowMs - elapsed) / windowMs;
  const estimated = prevCount * weight + currCount;

  if (estimated >= max) {
    return { allowed: false, count: Math.floor(estimated), resetSeconds };
  }

  const nextCurr = currCount + 1;
  memoryStore.set(currKey, {
    count: nextCurr,
    expiresAt: (currWindow + 2) * windowMs,
  });

  return {
    allowed: true,
    count: Math.floor(prevCount * weight + nextCurr),
    resetSeconds,
  };
};

// Extract user ID from req.user or Bearer token (for global middleware before route auth)
const extractUserId = (req: Request): string | null => {
  const reqUser = (req as any).user;
  if (reqUser?.id || reqUser?._id) {
    return String(reqUser.id || reqUser._id);
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && token !== "null" && token !== "undefined") {
      try {
        const decoded = jwt.decode(token) as Record<string, any> | null;
        const uid = decoded?._id || decoded?.id;
        if (uid) return String(uid);
      } catch {
        // Ignore malformed tokens; fall back to IP
      }
    }
  }
  return null;
};

const defaultUserOrIpKey = (req: Request): string => {
  const uid = extractUserId(req);
  if (uid) return `u:${uid}`;
  return `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;
};

const authIdentifierKey = (req: Request): string => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const identifier = String(
    req.body?.email || req.body?.phone || req.body?.userName || ""
  )
    .trim()
    .toLowerCase();
  return identifier ? `ip:${ip}:id:${identifier}` : `ip:${ip}`;
};

export const createSlidingWindowLimiter = (options: RateLimiterOptions) => {
  const {
    prefix,
    windowMs,
    max,
    message,
    keyGenerator = defaultUserOrIpKey,
  } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identity = keyGenerator(req);
      const baseKey = `rl:${prefix}:${identity}`;
      const now = Date.now();
      const currWindow = Math.floor(now / windowMs);
      const elapsed = now - currWindow * windowMs;
      const resetSeconds = Math.max(1, Math.ceil((windowMs - elapsed) / 1000));

      let allowed = true;
      let count = 0;

      if (redisConnection.status === "ready") {
        const prevKey = `${baseKey}:${currWindow - 1}`;
        const currKey = `${baseKey}:${currWindow}`;
        const result = (await redisConnection.eval(
          SLIDING_WINDOW_LUA,
          2,
          prevKey,
          currKey,
          String(windowMs),
          String(elapsed),
          String(max)
        )) as [number, number, number];

        allowed = result[0] === 1;
        count = Number(result[1]) || 0;
      } else {
        const fallback = checkMemorySlidingWindow(baseKey, windowMs, max);
        allowed = fallback.allowed;
        count = fallback.count;
      }

      const remaining = Math.max(0, max - count);
      res.setHeader("RateLimit-Limit", String(max));
      res.setHeader("RateLimit-Remaining", String(remaining));
      res.setHeader("RateLimit-Reset", String(resetSeconds));

      if (!allowed) {
        res.setHeader("Retry-After", String(resetSeconds));
        return res.status(429).json({
          success: false,
          statusCode: 429,
          message,
        });
      }

      return next();
    } catch {
      // Fail-open so a transient Redis error never takes down the API
      return next();
    }
  };
};

// Global API rate limiter: 2000 requests per minute per user (or IP if guest)
export const globalLimiter = createSlidingWindowLimiter({
  prefix: "global",
  windowMs: 60 * 1000,
  max: 2000,
  message: "Too many requests, please try again in a moment.",
});

// Image / static files rate limiter: 3000 requests per minute per user/IP
export const imageLimiter = createSlidingWindowLimiter({
  prefix: "image",
  windowMs: 60 * 1000,
  max: 3000,
  message: "Too many image requests, please try again later.",
});

// Authentication endpoints rate limiter: 20 requests per 15 minutes per (IP + email/phone)
export const authLimiter = createSlidingWindowLimiter({
  prefix: "auth",
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: authIdentifierKey,
  message:
    "Too many authentication attempts. Please try again after 15 minutes.",
});

// OTP verification limiter: 10 requests per 5 minutes per (IP + email/phone)
export const otpLimiter = createSlidingWindowLimiter({
  prefix: "otp",
  windowMs: 5 * 60 * 1000,
  max: 10,
  keyGenerator: authIdentifierKey,
  message:
    "Too many OTP verification attempts. Please try again after 5 minutes.",
});

// Click/View metric tracking limiter: 60 requests per minute per user/IP
export const trackingLimiter = createSlidingWindowLimiter({
  prefix: "tracking",
  windowMs: 60 * 1000,
  max: 60,
  message: "Too many tracking requests, please slow down.",
});

// Search API limiter: 60 requests per minute per user (safe on shared tournament Wi-Fi)
export const searchLimiter = createSlidingWindowLimiter({
  prefix: "search",
  windowMs: 60 * 1000,
  max: 60,
  message:
    "Too many search requests, please slow down and try again in a moment.",
});
