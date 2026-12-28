import { Contact, CrmClient, CrmDeal, CrmFollowUp, Lead } from "@/models";
import { makeDemoAvatarSvg } from "@/lib/crm-images";
import { computeLeadMcpScore } from "@/lib/mcp-crm";

export async function seedCrmDemoData() {
  const existingContacts = await Contact.countDocuments({ isCrmDemo: true });
  const existingLeads = await Lead.countDocuments({ isCrmDemo: true });
  if (existingContacts > 0 || existingLeads > 0) {
    return { alreadySeeded: true, customers: existingContacts, leads: existingLeads };
  }

  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const hoursAhead = (h: number) => new Date(now.getTime() + h * 3_600_000);

  const demoCustomers = [
    {
      type: "customer" as const,
      name: "Haji Abdur Rahman",
      mobile: "01711223344",
      whatsapp: "01711223344",
      email: "rahman.haji@example.com",
      contactPerson: "Abdur Rahman",
      group: "Hajj VIP",
      location: "Banani",
      city: "Dhaka",
      address: "House 24, Road 11, Banani, Dhaka",
      creditLimit: 500000,
      openingBalance: 120000,
      balance: 120000,
      mcpPriority: "urgent" as const,
      tags: ["Hajj 2027", "VIP Family"],
      avatarUrl: makeDemoAvatarSvg("Abdur Rahman", "#0F172A", "#0EA5E9"),
      notes: "Confirmed Platinum Hajj package for 3 family members.",
      isCrmDemo: true,
    },
    {
      type: "customer" as const,
      name: "Mahmudul Hasan",
      mobile: "01819556677",
      whatsapp: "01819556677",
      email: "mahmud.syl@example.com",
      contactPerson: "Mahmudul Hasan",
      group: "Umrah",
      location: "Zindabazar",
      city: "Sylhet",
      address: "Amberkhana Point, Sylhet",
      creditLimit: 250000,
      openingBalance: 45000,
      balance: 45000,
      mcpPriority: "high" as const,
      tags: ["Ramadan Umrah", "Repeat Client"],
      avatarUrl: makeDemoAvatarSvg("Mahmudul Hasan", "#7C3AED", "#EC4899"),
      notes: "Interested in 14-day Ramadan Umrah upgrade near Haram.",
      isCrmDemo: true,
    },
    {
      type: "customer" as const,
      name: "Mrs. Fatema Begum",
      mobile: "01911889900",
      whatsapp: "01911889900",
      email: "fatema.ctg@example.com",
      contactPerson: "Tariqul Islam (Son)",
      group: "Umrah",
      location: "GEC Circle",
      city: "Chattogram",
      address: "East Nasirabad, Chattogram",
      creditLimit: 200000,
      openingBalance: 0,
      balance: 0,
      mcpPriority: "normal" as const,
      tags: ["Wheelchair Assistance", "Makkah Hotel"],
      avatarUrl: makeDemoAvatarSvg("Fatema Begum", "#059669", "#0EA5E9"),
      notes: "Prefers ground-floor transport & direct Saudia flight.",
      isCrmDemo: true,
    },
    {
      type: "customer" as const,
      name: "Al-Barakah Travels Corp.",
      mobile: "01677334455",
      whatsapp: "01677334455",
      email: "ops@albarakah.example.com",
      contactPerson: "Kamrul Islam",
      group: "Corporate",
      location: "Motijheel",
      city: "Dhaka",
      address: "82 Motijheel C/A, Dhaka",
      creditLimit: 800000,
      openingBalance: 85000,
      balance: 85000,
      mcpPriority: "high" as const,
      tags: ["Corporate Ticketing", "B2B"],
      avatarUrl: makeDemoAvatarSvg("Al-Barakah", "#EA580C", "#F59E0B"),
      notes: "Monthly group air tickets & Umrah visa processing.",
      isCrmDemo: true,
    },
  ];

  const createdContacts = await Contact.insertMany(demoCustomers);

  const createdCrmClients = await CrmClient.insertMany(
    createdContacts.map((c) => ({
      name: c.name,
      mobile: c.mobile,
      email: c.email,
      company: c.city,
      avatarUrl: c.avatarUrl,
      contactId: c._id,
      notes: c.notes,
      status: "active",
      isCrmDemo: true,
    })),
  );

  const demoLeadsRaw = [
    {
      name: "Md. Shafiqul Alam",
      mobile: "01755443322",
      whatsapp: "01755443322",
      email: "shafiq.alam@example.com",
      company: "Alam Group, Uttara",
      product: "VIP Umrah Family (4 Pax)",
      source: "Facebook Ads",
      ownerName: "Shukran Admin",
      rating: "hot",
      status: "open",
      estimatedBudget: 640000,
      urgencyLevel: "critical",
      nextFollowUp: hoursAgo(26),
      avatarUrl: makeDemoAvatarSvg("Shafiqul Alam", "#DC2626", "#F97316"),
      notes: "Asked for immediate hotel confirmation near Clock Tower.",
      isCrmDemo: true,
    },
    {
      name: "Nusrat Jahan Chowdhury",
      mobile: "01844221199",
      whatsapp: "01844221199",
      email: "nusrat.c@example.com",
      company: "Dhanmondi, Dhaka",
      product: "Ramadan Last 10 Days Umrah",
      source: "WhatsApp",
      ownerName: "Shukran Admin",
      rating: "hot",
      status: "open",
      estimatedBudget: 390000,
      urgencyLevel: "high",
      nextFollowUp: null,
      avatarUrl: makeDemoAvatarSvg("Nusrat Jahan", "#7C3AED", "#6366F1"),
      notes: "Hot inquiry from WhatsApp — waiting for quote callback.",
      isCrmDemo: true,
    },
    {
      name: "Hafez Zakir Hossain",
      mobile: "01733998811",
      whatsapp: "01733998811",
      company: "Cumilla Madrasah",
      product: "Hajj Economy Package 2027",
      source: "Referral",
      ownerName: "Sales Desk",
      rating: "warm",
      status: "open",
      estimatedBudget: 520000,
      urgencyLevel: "normal",
      nextFollowUp: hoursAhead(3),
      avatarUrl: makeDemoAvatarSvg("Zakir Hossain", "#0284C7", "#06B6D4"),
      notes: "Group of 6 pilgrims preparing passports this week.",
      isCrmDemo: true,
    },
    {
      name: "Saiful Islam Bhuiyan",
      mobile: "01922776655",
      whatsapp: "01922776655",
      company: "Feni",
      product: "Saudi Work Visa + Ticket",
      source: "Walk-in",
      ownerName: "Sales Desk",
      rating: "warm",
      status: "open",
      estimatedBudget: 185000,
      urgencyLevel: "normal",
      nextFollowUp: hoursAhead(28),
      avatarUrl: makeDemoAvatarSvg("Saiful Islam", "#059669", "#10B981"),
      notes: "Needs medical & BMET clearance timeline.",
      isCrmDemo: true,
    },
    {
      name: "Rezaul Karim",
      mobile: "01555667788",
      company: "Mirpur-10, Dhaka",
      product: "Air Ticket DAC–JED–DAC",
      source: "Website",
      ownerName: "Ticketing",
      rating: "cold",
      status: "open",
      estimatedBudget: 95000,
      urgencyLevel: "normal",
      nextFollowUp: hoursAhead(72),
      avatarUrl: makeDemoAvatarSvg("Rezaul Karim", "#475569", "#64748B"),
      notes: "Checking Saudia vs Biman fare for February.",
      isCrmDemo: true,
    },
  ];

  const createdLeads = await Lead.insertMany(
    demoLeadsRaw.map((l) => ({
      ...l,
      mcpScore: computeLeadMcpScore(l),
    })),
  );

  // Follow-ups across Urgent Overdue, Today Urgent, Client Follow-ups, and Upcoming
  await CrmFollowUp.insertMany([
    {
      leadId: createdLeads[0]._id,
      leadName: createdLeads[0].name,
      kind: "lead",
      scheduledAt: hoursAgo(26),
      status: "scheduled",
      priority: "urgent",
      channel: "call",
      notes: "Send VIP Umrah quotation & confirm Makkah Swissotel rooms.",
      isCrmDemo: true,
    },
    {
      houseId: createdContacts[0]._id,
      clientId: createdCrmClients[0]._id,
      clientName: createdContacts[0].name,
      kind: "client",
      scheduledAt: hoursAgo(18),
      status: "scheduled",
      priority: "urgent",
      channel: "whatsapp",
      notes: "Follow up on remaining ৳1,20,000 installment & passport copy.",
      isCrmDemo: true,
    },
    {
      leadId: createdLeads[2]._id,
      leadName: createdLeads[2].name,
      kind: "lead",
      scheduledAt: hoursAhead(2),
      status: "ongoing",
      priority: "high",
      channel: "visit",
      notes: "Office visit scheduled for 6-person Hajj briefing.",
      isCrmDemo: true,
    },
    {
      houseId: createdContacts[1]._id,
      clientId: createdCrmClients[1]._id,
      clientName: createdContacts[1].name,
      kind: "client",
      scheduledAt: hoursAhead(3),
      status: "scheduled",
      priority: "high",
      channel: "call",
      notes: "Confirm Ramadan Umrah ticket issuance & Madinah transport.",
      isCrmDemo: true,
    },
    {
      leadId: createdLeads[3]._id,
      leadName: createdLeads[3].name,
      kind: "lead",
      scheduledAt: hoursAhead(28),
      status: "scheduled",
      priority: "normal",
      channel: "call",
      notes: "Check medical slip status for Saudi visa stamping.",
      isCrmDemo: true,
    },
  ]);

  await CrmDeal.insertMany([
    {
      title: "VIP Umrah Family Package (4 Pax)",
      value: 640000,
      stage: "proposal",
      leadId: createdLeads[0]._id,
      leadName: createdLeads[0].name,
      notes: "Proposal sent; awaiting advance deposit.",
      isCrmDemo: true,
    },
    {
      title: "Platinum Hajj Group (3 Pax)",
      value: 1950000,
      stage: "negotiation",
      clientId: createdCrmClients[0]._id,
      clientName: createdContacts[0].name,
      notes: "Finalizing Arafat/Mina VIP tent allocation.",
      isCrmDemo: true,
    },
    {
      title: "Ramadan 14-Day Umrah",
      value: 390000,
      stage: "qualified",
      leadId: createdLeads[1]._id,
      leadName: createdLeads[1].name,
      notes: "Hot WhatsApp inquiry; hotel availability confirmed.",
      isCrmDemo: true,
    },
    {
      title: "Corporate Group Ticketing Q1",
      value: 420000,
      stage: "won",
      clientId: createdCrmClients[3]._id,
      clientName: createdContacts[3].name,
      notes: "Signed corporate agreement for monthly group seats.",
      isCrmDemo: true,
    },
  ]);

  return {
    alreadySeeded: false,
    customers: createdContacts.length,
    leads: createdLeads.length,
  };
}

export async function clearCrmDemoData() {
  const [contacts, clients, leads, follows, deals] = await Promise.all([
    Contact.deleteMany({ isCrmDemo: true }),
    CrmClient.deleteMany({ isCrmDemo: true }),
    Lead.deleteMany({ isCrmDemo: true }),
    CrmFollowUp.deleteMany({ isCrmDemo: true }),
    CrmDeal.deleteMany({ isCrmDemo: true }),
  ]);
  return {
    deleted: {
      customers: contacts.deletedCount || 0,
      clients: clients.deletedCount || 0,
      leads: leads.deletedCount || 0,
      followups: follows.deletedCount || 0,
      deals: deals.deletedCount || 0,
    },
  };
}
