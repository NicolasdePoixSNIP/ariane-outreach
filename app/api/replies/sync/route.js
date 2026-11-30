import { NextResponse } from "next/server";
import { syncRepliesNow } from "@/lib/engine";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req) {
  await syncRepliesNow({ force: true });
  return NextResponse.redirect(new URL("/", req.url), 303);
}
