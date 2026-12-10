import { NextResponse } from "next/server";
import { redis, redisConfigured } from "@/lib/redis";

export const dynamic = "force-dynamic";
const KEY = "export:linkedin-db";

export async function GET() {
  if (!redisConfigured) return NextResponse.json({ configured: false, state: null });
  const state = await redis.get(KEY);
  return NextResponse.json({ configured: true, state: state || null });
}

export async function POST(req) {
  if (!redisConfigured) return NextResponse.json({ error: "Base non configurée" }, { status: 503 });
  const b = await req.json();
  if (!b || typeof b.last !== "string" || typeof b.snap !== "object") return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  await redis.set(KEY, { last: b.last, mode: b.mode === "all" ? "all" : "new", count: Number(b.count) || 0, snap: b.snap });
  return NextResponse.json({ ok: true });
}
