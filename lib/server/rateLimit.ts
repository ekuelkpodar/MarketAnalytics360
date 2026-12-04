// Minimal in-memory limiter. It is per server instance, so it only blunts casual abuse of the
// AI endpoint until real authentication and a shared store arrive in Phase 1.

const hits = new Map<string, number[]>();

export function allowRequest(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    hits.forEach((times, k) => {
      if (times.every((t) => now - t >= windowMs)) hits.delete(k);
    });
  }
  return true;
}

export function resetRateLimit() {
  hits.clear();
}
