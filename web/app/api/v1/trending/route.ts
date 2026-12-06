import { NextResponse } from "next/server";
import { getTrendingData, securityHeaders } from "@/lib/server-engine";

export async function GET() {
  const data = await getTrendingData();
  return NextResponse.json(data, { headers: securityHeaders(false) });
}
