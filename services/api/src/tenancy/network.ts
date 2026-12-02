import { applyLicenses, orgFeatures } from '@rydo/shared';
import type { PrismaService } from '../prisma/prisma.service';

type OrgRow = { id: string; status: string; features: unknown; licenses: { product: 'SHARE' | 'ENTERPRISE' | 'CAMPUS'; status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED'; startsAt: Date; expiresAt: Date | null }[] };

/**
 * Every offered ride is open to riders of every company on RYDO (owner's rule, 2026-12-01). A company takes part while it
 * is active and its RYDO Share is on with a valid licence; a paused or unlicensed company neither sees nor shows rides
 * across companies. Cross-company riders still see only the driver's first name, photo, company and vehicle.
 */
function sharing(o: OrgRow) {
  return o.status === 'ACTIVE' && applyLicenses(orgFeatures(o.features), o.licenses as never).share;
}

const select = { id: true, status: true, features: true, licenses: { select: { product: true, status: true, startsAt: true, expiresAt: true } } } as const;

/** The companies whose rides this company's riders may see: every company sharing rides, this one first. */
export async function rideOrgIds(prisma: PrismaService, organizationId: string): Promise<string[]> {
  const rows = (await prisma.organization.findMany({ where: { status: 'ACTIVE' }, select })) as OrgRow[];
  const me = rows.find((o) => o.id === organizationId);
  if (!me || !sharing(me)) return [organizationId];
  return [organizationId, ...rows.filter((o) => o.id !== organizationId && sharing(o)).map((o) => o.id)];
}
