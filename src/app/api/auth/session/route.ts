import { NextRequest, NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth/request-user";

export async function GET(request: NextRequest) {
  const user = await getRequestUser(request);
  return NextResponse.json({ user }, { headers: { "cache-control": "no-store" } });
}
