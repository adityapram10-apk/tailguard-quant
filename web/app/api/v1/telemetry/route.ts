import { NextResponse } from "next/server";
import { getTelemetryPayload, securityHeaders } from "@/lib/server-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await getTelemetryPayload();
  return NextResponse.json(data, { headers: securityHeaders(true) });
}
