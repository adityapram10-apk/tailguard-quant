import { NextRequest, NextResponse } from "next/server";
import { getPoolsWithSparklines, securityHeaders } from "@/lib/server-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cohort = req.nextUrl.searchParams.get("cohort") || "all";
  return NextResponse.json(await getPoolsWithSparklines(cohort), {
    headers: securityHeaders(false),
  });
}
