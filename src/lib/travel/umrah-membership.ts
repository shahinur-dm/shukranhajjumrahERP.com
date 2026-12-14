import { UmrahGroup, UmrahGroupMember } from "@/models/travel";

/** Umrah groups that still hold a live membership obligation. */
export const ACTIVE_UMRAH_GROUP_STATUSES = ["open", "full", "departed"] as const;

export type ActiveUmrahMembership = {
  passengerId: string;
  groupId: string;
  groupName: string;
  groupCode: string;
  travelMonth: string;
  departureDate: string | null;
  returnDate: string | null;
  groupStatus: string;
  memberId: string;
  packageSubOption: string;
  agreedPrice: number;
  assignedAt: string | null;
};

/**
 * Finds live (active-group) Umrah memberships for the given passengers.
 * Completed / cancelled memberships and deactivated groups do not block a
 * passenger from a future journey.
 */
export async function findActiveUmrahMemberships(
  passengerIds: string[],
  excludeGroupId?: string,
): Promise<ActiveUmrahMembership[]> {
  if (!passengerIds.length) return [];
  const groups = (await UmrahGroup.find({
    isDeleted: false,
    status: { $in: ACTIVE_UMRAH_GROUP_STATUSES as unknown as string[] },
    isActive: { $ne: false },
  })
    .select("_id groupCode groupName travelMonth departureDate returnDate status")
    .lean()) as Array<Record<string, unknown>>;
  if (!groups.length) return [];
  const groupIds = groups.map((g) => g._id);
  const groupMap = new Map(groups.map((g) => [String(g._id), g]));

  const members = (await UmrahGroupMember.find({
    passengerId: { $in: passengerIds },
    groupId: { $in: groupIds },
  })
    .select("passengerId groupId packageSubOption agreedPrice assignedAt")
    .lean()) as Array<Record<string, unknown>>;

  const out: ActiveUmrahMembership[] = [];
  for (const m of members) {
    const gid = String(m.groupId);
    if (excludeGroupId && gid === excludeGroupId) continue;
    const g = groupMap.get(gid);
    if (!g) continue;
    out.push({
      passengerId: String(m.passengerId),
      groupId: gid,
      groupName: String(g.groupName || ""),
      groupCode: String(g.groupCode || ""),
      travelMonth: String(g.travelMonth || ""),
      departureDate: g.departureDate ? new Date(String(g.departureDate)).toISOString() : null,
      returnDate: g.returnDate ? new Date(String(g.returnDate)).toISOString() : null,
      groupStatus: String(g.status || ""),
      memberId: String(m._id),
      packageSubOption: String(m.packageSubOption || ""),
      agreedPrice: Number(m.agreedPrice || 0),
      assignedAt: m.assignedAt ? new Date(String(m.assignedAt)).toISOString() : null,
    });
  }
  return out;
}

export class ActiveMembershipError extends Error {
  details: ActiveUmrahMembership;
  constructor(details: ActiveUmrahMembership) {
    super("already_in_active_group");
    this.name = "ActiveMembershipError";
    this.details = details;
  }
}
