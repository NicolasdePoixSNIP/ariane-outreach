import { NextResponse } from "next/server";
import { findOptout } from "@/lib/optout";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req) {
  try {
    const { text } = await req.json();
    return NextResponse.json(await findOptout(String(text || "").slice(0, 5000)));
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
