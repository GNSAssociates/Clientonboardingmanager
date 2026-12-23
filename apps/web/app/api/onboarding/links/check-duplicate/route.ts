import { NextRequest, NextResponse } from 'next/server';
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { getDb } from '@gns/db';
import { sql } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  const companyNumber = req.nextUrl.searchParams.get('companyNumber')?.trim();
  const companyName = req.nextUrl.searchParams.get('companyName')?.trim();
  if (!companyNumber && !companyName) {
    return NextResponse.json({ duplicates: [] });
  }

  try {
    const db = getDb();
    const byNumber = companyNumber ? sql`company_number = ${companyNumber}` : sql`false`;
    const byName = companyName ? sql`LOWER(company_name) = LOWER(${companyName})` : sql`false`;
    const rows = await db.execute(sql`
      SELECT token, company_name, company_number, status, firm_slug, accepted_at, sent_at
        FROM onboarding_links
       WHERE (${byNumber} OR ${byName}) AND status != 'draft'
       ORDER BY sent_at DESC
       LIMIT 10`) as unknown as Array<Record<string, unknown>>;

    const duplicates = (rows ?? []).map((r) => ({
      token: r.token,
      companyName: r.company_name,
      companyNumber: r.company_number,
      status: r.status,
      firmSlug: r.firm_slug,
      acceptedAt: r.accepted_at,
      sentAt: r.sent_at,
    }));

    return NextResponse.json({ duplicates });
  } catch (e) {
    console.error('Duplicate check error:', e);
    return NextResponse.json({ duplicates: [] });
  }
}
