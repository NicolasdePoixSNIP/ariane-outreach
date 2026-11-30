import { NextResponse } from "next/server";
import { applyOptout } from "@/lib/optout";
export const runtime = "nodejs";
export async function POST(req) {
  try {
    const b = await req.json();
    return NextResponse.json(await applyOptout({ ids: (b.ids || []).slice(0, 20), email: b.email, prenom: b.prenom, nom: b.nom, note: b.note }));
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
