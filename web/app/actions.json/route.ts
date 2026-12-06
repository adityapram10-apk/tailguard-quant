import { NextResponse } from "next/server";
import { solanaActionHeaders } from "@/lib/server-engine";

export async function OPTIONS() {
  return new NextResponse(null, { status: 200, headers: solanaActionHeaders() });
}

export async function GET() {
  return NextResponse.json(
    {
      rules: [
        { pathPattern: "/trade/*", apiPath: "/api/actions/trade/*" },
        { pathPattern: "/api/actions/trade/*", apiPath: "/api/actions/trade/*" },
      ],
    },
    { headers: solanaActionHeaders() }
  );
}
