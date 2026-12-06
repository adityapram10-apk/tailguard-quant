import { NextRequest, NextResponse } from "next/server";
import { getPoolsWithSparklines, securityHeaders } from "@/lib/server-engine";

export async function GET(req: NextRequest) {
  const cohort = req.nextUrl.searchParams.get("cohort") || "all";
  return NextResponse.json(getPoolsWithSparklines(cohort), {
    headers: securityHeaders(false),
  });
}
